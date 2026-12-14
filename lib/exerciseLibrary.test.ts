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
    ['MONDAY | Main Exercises | Front Squat | 3x5 @ RPE 8', { result: 'found', name: 'Front Squat' }],
    ['MONDAY | Throwing | Moderate Long Toss | 35 @ I3', { result: 'found', name: 'Moderate Intent Long Toss' }], // renamed: old name still works
    ['MONDAY | Throwing | Moderate Intent Long Toss | 35 @ I3', { result: 'found', name: 'Moderate Intent Long Toss' }], // new name
    ['TUESDAY | Throwing | moderate long toss | 35 @ I3', { result: 'found', name: 'Moderate Intent Long Toss' }], // capitals do not matter
    ['TUESDAY | Post-Throwing | Reverse Throws | 2x10', { result: 'retired', name: 'Reverse Throws' }], // retired: recognised, then refused with a reason
    ['WEDNESDAY | Throwing | Trace Throws | 2x10', { result: 'found', name: 'Trace Throws' }],
    ['WEDNESDAY | Throwing | Ten Toes Long Toss | 20 @ I3', { result: 'found', name: 'Ten Toes Long Toss' }], // new
    ['THURSDAY | Accessory | Single-Arm Dead Hang | 3x30', { result: 'not in library' }], // cut at the coach's request
    ['FRIDAY | Throwing | Slide Steps | 2x10', { result: 'found', name: 'Slide Steps' }],
    ['MONDAY | Accessory | Bodyweight Single Leg RDL | 3x8', { result: 'found', name: 'Single Leg RDL' }], // merged into the existing Single Leg RDL
    ['MONDAY | Throwing | On-Line Flat Ground | 25 @ I3', { result: 'found', name: 'On-Line Long Toss' }], // renamed
    ['MONDAY | Throwing | Mound Work from Chain Position | 10 @ I3', { result: 'not in library' }], // cut at the coach's request
    ['MONDAY | Pre-Throwing | Rapid Reps | 2x15', { result: 'found', name: 'Rapid Reps' }], // added from the V8 document
    ['MONDAY | Pre-Throwing | 90/90 Breathing | 1x10', { result: 'found', name: '90/90 Breathing' }], // added from the V8 document
    ['TUESDAY | Main Exercises | Barbell Back Squat | 3x5 @ RPE 8', { result: 'retired', name: 'Barbell Back Squat' }], // retired
    ['TUESDAY | Main Exercises | Tempo Front Squat | 3x5', { result: 'found', name: 'Tempo Front Squat' }], // renamed from Tempo Back Squat
    ['TUESDAY | Main Exercises | Tempo Back Squat | 3x5', { result: 'not in library' }], // no old-name alias: a back squat must not turn into a front squat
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
    for (const n of ['Rapid Reps', 'Rebounds', 'Skin The Cat', 'Dumbbell ER', 'Prone Y Iso', 'Biceps Curl Iso', 'Bent-Arm Plank Iso', '90/90 Breathing',
      'Single Leg Stance Hold', 'Split Squat', 'Plate Pinches', 'Altitude Drops',
      'Barbell Squat Jump', 'Barbell Overhead Press for Speed', 'Overcoming Isometric Lunge', 'Tempo Front Squat', 'On-Line Long Toss',
      'Ten Toes', 'Ten Toes Long Toss', 'Trace Throws', 'Snap Throws', 'Split-Stance Snap Throws',
      'Reverse Stationary Throws', 'Stepovers', 'Stomp and Stepovers', 'Slide Steps']) {
      expect(findExerciseByName(live, n), n).toBeTruthy()
    }
  })

  it('retires the exercises the coach removed', () => {
    for (const n of ['Roll-In Throws', 'Flecha Javelin Throw', 'Turbo Javelin Throw', 'Variable Condition Flat Ground', 'Landmine Push Jerk',
      'Barbell Back Squat', 'Band Finger Flexion Release Position']) {
      expect(findExerciseByName(BUILT_IN_EXERCISES, n)?.deprecated, n).toBe(true)
    }
    // Cut outright (never retired): the placeholder entries.
    for (const n of ['Landmine IR Slow Lowering', 'Overcoming Isometric Wrist Series', 'Single-Arm Dead Hang', 'Hand Drop and Stick',
      'Upper Body Altitude Drop', 'Mound Work from Chain Position', 'Mound Work Reverse Chaining']) {
      expect(findExerciseByName(BUILT_IN_EXERCISES, n), n).toBeUndefined()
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
