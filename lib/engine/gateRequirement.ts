import { EngineAthleteState, EngineExercise, EngineSlot, Gate, RuleResult } from './types'

// Loaded jump variants -- keyed by exercise id, not movement_category, since only the LOADED
// version of a jump requires this gate. The unloaded bodyweight version of the same movement
// (Broad Jump, Lateral Bound, Pogo Hops, etc) does not -- gating the whole category would
// incorrectly catch those too.
const EXERCISE_GATE_REQUIREMENTS: Record<string, Gate> = {
  ex_069: 'G1', // Trap Bar Jump
  ex_070: 'G1', // DB Jump Shrug
  ex_071: 'G1', // DB Squat Jump
  ex_072: 'G1', // Barbell Squat Jump (was Band-Resisted Squat Jump)
  ex_073: 'G1', // Weighted Broad Jump
  ex_074: 'G1', // Weighted Lateral Bound
}

// Whole-category gates: every exercise in the category shares the same requirement, no
// per-exercise exceptions within it.
const CATEGORY_GATE_REQUIREMENTS: Record<string, Gate> = {
  unilateral_lateral_power: 'G2', // single-leg plyometrics: Lateral Bound, Skater Jump (unloaded)
  keat: 'G3', // Depth Jump, Altitude Landing, Altitude Drops (was Overspeed Eccentric Drop)
}

// Bounce-phase throwing drills (hop throws) are single-leg plyometric ground contacts, same
// risk profile as unilateral_lateral_power above -- but they live under movement_category
// 'throwing_progression_drill', not one of the lateral-power categories, so they're gated by
// throwing_phase instead of movement_category.
const THROWING_PHASE_GATE_REQUIREMENTS: Record<string, Gate> = {
  Bounce: 'G2',
}

// Human-readable name per gate, matching the principles doc's §3.3 criteria table -- used
// anywhere a bare gate code (e.g. "G3") would otherwise be shown to a coach with no way to
// tell what it means without cross-referencing that section.
export const GATE_LABELS: Record<Gate, string> = {
  G1: 'Loaded Jumps / Advanced Plyometrics',
  G2: 'Single-Leg Plyometrics',
  G3: 'Depth Jumps / KEAT',
  G4: 'Drop Heights Above 18 Inches',
  T1: 'High-Intent Throwing (I4/I5)',
  T2: 'Weighted Implements',
  T3: 'Pulldowns / Velocity Testing',
  T4: 'High-Intent Mechanical Change',
}

// Kill switch, 2026-11-11: all gates (G1-G4, T1-T4) are OFF. The coach asked for them to be
// removed for now because they were getting in the way of writing programs. Nothing is
// deleted: the requirements above, the per-athlete gates_passed toggles, and the engine tests
// stay in place, so flipping this back to false restores the old behaviour with no data change.
// While true, resolveRequiredGate() returns undefined for every exercise, which is what every
// caller (the import/add checks in app/coach/page.tsx and the athlete-constraints block for the
// AI prompt) keys off.
export const GATES_DISABLED = true

// Exposed separately from checkGateRequirement so callers that need to know WHAT a gate
// unlocks (e.g. athleteConstraints.ts building a "gates not passed, and what each blocks"
// list) can resolve any given exercise's requirement without re-deriving this lookup order
// themselves. Precedence: exercise-specific, then movement_category, then throwing_phase.
export function resolveRequiredGate(exercise: EngineExercise): Gate | undefined {
  if (GATES_DISABLED) return undefined
  return (
    EXERCISE_GATE_REQUIREMENTS[exercise.id] ??
    (exercise.movement_category ? CATEGORY_GATE_REQUIREMENTS[exercise.movement_category] : undefined) ??
    (exercise.throwing_phase ? THROWING_PHASE_GATE_REQUIREMENTS[exercise.throwing_phase] : undefined)
  )
}

export function checkGateRequirement(athleteState: EngineAthleteState, slot: EngineSlot): RuleResult {
  const required = resolveRequiredGate(slot.exercise)
  if (!required) return { ok: true }
  if (athleteState.gates_passed.includes(required)) return { ok: true }
  return { ok: false, reason: `"${slot.exercise.name}" requires gate ${required}, which this pitcher hasn't passed.` }
}
