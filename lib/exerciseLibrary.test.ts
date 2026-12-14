import { describe, it, expect } from 'vitest'
import { BUILT_IN_EXERCISES, findExerciseByName, LIBRARY_VERSION } from './exerciseLibrary'
import { checkDeprecated } from './engine/deprecatedGate'
import { CATEGORY_ORDER } from './exerciseCategories'
import type { EquipmentTier } from './engine/types'

// The same steps the paste parser takes for the name part of a line: split on "|", find the exercise by
// name (or older name), then refuse a retired one. (The rest of the parser, sets and reps and the
// engine rules, is unchanged and lives in app/coach/page.tsx.)
type Outcome = { result: 'found' | 'retired' | 'not in library' | 'bad category'; name?: string }
function resolve(line: string): Outcome {
  const parts = line.split('|').map(p => p.trim())
  const [cat, nameRaw] = [parts[1], parts[2]] // every sample line starts with the day, then category, then name
  if (!(CATEGORY_ORDER as readonly string[]).includes(cat)) return { result: 'bad category' }
  const match = findExerciseByName(BUILT_IN_EXERCISES, nameRaw)
  if (!match) return { result: 'not in library' }
  const ok = checkDeprecated({ equipment_tier: null, throwing_status: null, gates_passed: [] }, {
    day: 'Monday', category: cat,
    exercise: { id: match.id, name: match.name, movement_category: match.movement_category, equipment_tier: match.equipment_tier as EquipmentTier | null, deprecated: match.deprecated, throwing_phase: match.throwing_phase },
    intent_level: null,
  })
  return { result: ok.ok ? 'found' : 'retired', name: match.name }
}

describe('paste lines resolve against the cleaned library', () => {
  const cases: [string, Outcome][] = [
    ['MONDAY | Main Exercises | Barbell Back Squat | 3x5 @ RPE 8', { result: 'found', name: 'Barbell Back Squat' }],
    ['MONDAY | Throwing | Moderate Long Toss | 35 @ I3', { result: 'found', name: 'Moderate Intent Long Toss' }], // renamed: old name still works
    ['MONDAY | Throwing | Moderate Intent Long Toss | 35 @ I3', { result: 'found', name: 'Moderate Intent Long Toss' }], // new name
    ['TUESDAY | Throwing | moderate long toss | 35 @ I3', { result: 'found', name: 'Moderate Intent Long Toss' }], // capitals do not matter
    ['TUESDAY | Post-Throwing | Reverse Throws | 2x10', { result: 'retired', name: 'Reverse Throws' }], // retired: recognised, then refused with a reason
    ['WEDNESDAY | Throwing | Trace Throws | 2x10', { result: 'found', name: 'Trace Throws' }],
    ['WEDNESDAY | Throwing | Ten Toes Long Toss | 20 @ I3', { result: 'found', name: 'Ten Toes Long Toss' }], // new
    ['THURSDAY | Accessory | Single-Arm Dead Hang | 3x30', { result: 'found', name: 'Single-Arm Dead Hang' }], // new
    ['FRIDAY | Throwing | Slide Steps | 2x10', { result: 'found', name: 'Slide Steps' }],
    ['FRIDAY | Throwing | Made Up Drill | 2x10', { result: 'not in library' }],
    ['SATURDAY | Conditioning | Finger Curls | 2x10', { result: 'bad category' }], // the old "Conditioning" header is mapped earlier in the parser, not here
  ]
  for (const [line, expected] of cases) {
    it(line, () => { expect(resolve(line)).toEqual(expected) })
  }
})

describe('library rules', () => {
  const live = BUILT_IN_EXERCISES.filter(e => !e.deprecated)

  it('has a version', () => { expect(LIBRARY_VERSION).toBe('8.0') })

  it('every id is unique, and every name and older name points at one exercise', () => {
    expect(new Set(BUILT_IN_EXERCISES.map(e => e.id)).size).toBe(BUILT_IN_EXERCISES.length)
    const keys = BUILT_IN_EXERCISES.flatMap(e => [e.name, ...(e.aliases ?? [])].map(n => n.toLowerCase()))
    const dupes = keys.filter((k, i) => keys.indexOf(k) !== i)
    expect(dupes).toEqual([])
  })

  it('uses only the seven program categories and the three CNS levels', () => {
    for (const e of BUILT_IN_EXERCISES) {
      expect(CATEGORY_ORDER as readonly string[]).toContain(e.category)
      expect(['Low', 'Moderate', 'High']).toContain(e.cns)
    }
  })

  it('has no gate language, I-codes or Toren in live names and descriptions', () => {
    const bad = /\bgate\b|\bI[1-5]\b|\b[GT][1-3]\b|toren/i
    const offenders = live.filter(e => bad.test(`${e.name} ${e.description} ${e.plain_description ?? ''}`)).map(e => e.id)
    expect(offenders).toEqual([])
  })

  it('has the entries the cleanup asked for', () => {
    for (const n of ['Landmine IR Slow Lowering', 'Half-Kneeling Row Slow Lowering', 'Hand Drop and Stick', 'Single-Arm Dead Hang',
      'Hip Bridge Reach and Rotate', 'Overcoming Isometric Wrist Series', 'Chain Walk-Through (Dry)', 'Long Toss from Chain Position',
      'Mound Work from Chain Position', 'Ten Toes', 'Ten Toes Long Toss', 'Trace Throws', 'Snap Throws', 'Split-Stance Snap Throws',
      'Reverse Stationary Throws', 'Stepovers', 'Stomp and Stepovers', 'Slide Steps']) {
      expect(findExerciseByName(live, n), n).toBeTruthy()
    }
  })

  it('retires Reverse Throws but keeps Reverse Stationary Throws', () => {
    expect(findExerciseByName(BUILT_IN_EXERCISES, 'Reverse Throws')?.deprecated).toBe(true)
    expect(findExerciseByName(BUILT_IN_EXERCISES, 'Reverse Stationary Throws')?.deprecated).toBe(false)
  })

  it('the six winter drills say they are done daily in winter', () => {
    for (const n of ['Snap Throws', 'Split-Stance Snap Throws', 'Reverse Stationary Throws', 'Stepovers', 'Stomp and Stepovers', 'Slide Steps']) {
      expect(findExerciseByName(live, n)?.description).toMatch(/daily in winter/i)
    }
  })
})
