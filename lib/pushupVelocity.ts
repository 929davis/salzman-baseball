// Plyo push-up velocity estimate. SEPARATE from the CMJ estimate in lib/cmj.ts on purpose: the two
// are allowed to disagree, and nothing here feeds the CMJ number or the reverse.
//
// STATUS: PROVISIONAL, LOW CONFIDENCE. Read this before changing anything.
//
// 1. Force comes from timing, not a force plate. With flight time and the phase times from video, the
//    impulse-momentum relation gives an AVERAGE vertical force on the hands in each phase:
//        takeoff speed  v = g * flightTime / 2          (assumes hands leave and land at the same height)
//        average force  F = m_hands * (v / phaseTime + g)
//    where m_hands is the part of body mass carried by the hands. Sha & Dai (2021, BMC Sports Sci Med
//    Rehabil) measured the feet carrying about 0.34 body weights at the start of a plyo push-up, so the
//    hands carry about 0.66. The feet stay planted, so the body is not in true free flight and this
//    overstates speed somewhat. It is an estimate, not a measurement.
// 2. The velocity relationship is Driveline's, not ours. It was fitted to Driveline OpenBiomechanics
//    Project data (high_performance/hp_obp.csv, CC BY-NC-SA 4.0, non-commercial use): peak takeoff force
//    per pound of body weight against pitch_speed_mph, 417 athletes. The correlation is weak (r = 0.18)
//    and the typical error is about 8.4 mph. Only the two fitted numbers below are kept here, not the data.
// 3. Driveline's force is PEAK force from a force plate. Ours is an AVERAGE from timing. Nobody publishes
//    a conversion, so PEAK_FACTOR is 1 (our average is used as if it were the peak). That is an assumption,
//    named here so it can be changed in one place. Our averages tend to land at or above Driveline's median,
//    so a factor above 1 would make the overshoot worse, not better.
// 4. It knows nothing about age or playing level, which explain far more of pitch speed than any push-up
//    number (Driveline averages: high school 71 mph, college 83, pro 86).
//
// Plan: once 25-30 of this coach's athletes have both a push-up test and a radar velocity, refit the two
// numbers on that data, change MODEL_VERSION, and drop the "provisional" label if the fit supports it.

export const PUSHUP_VELOCITY_MODEL = {
  version: 'provisional-1',
  intercept: 73.938,        // mph at 0 N per lb (Driveline fit)
  slopeMphPerNPerLb: 1.3397,
  typicalErrorMph: 8.4,     // residual standard deviation of the Driveline fit
  correlation: 0.18,
  fittedOn: 417,
  // Observed range of peak takeoff force per lb in the Driveline data. Outside it we do not extrapolate.
  validNPerLbMin: 3.53,
  validNPerLbMax: 10.76,
}

export const HAND_LOAD_FRACTION = 0.66 // share of body mass carried by the hands (see note 1)
export const PEAK_FACTOR = 1           // assumption, see note 3
const G = 9.81
const LB_TO_KG = 0.453592

export type PushupRepTiming = {
  flightSec: number
  propulsionDurationSec?: number // Bottom of Loading Phase to Takeoff Time
  loweringDurationSec?: number   // Start Time (landing) to Bottom of Loading Phase
}

export type PushupForceEstimate = {
  avgTakeoffForceN?: number
  avgLandingForceN?: number
  takeoffNPerLb?: number
  repsUsedTakeoff: number
  repsUsedLanding: number
}

function mean(xs: number[]): number | undefined {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined
}

// Average vertical force on the hands in the propulsion phase and in the landing (lowering) phase,
// averaged over the reps that have the needed times. Needs the Bottom of Loading Phase marker.
export function estimatePushupForces(reps: PushupRepTiming[], bodyWeightLb: number, handLoadFraction = HAND_LOAD_FRACTION): PushupForceEstimate {
  const empty = { repsUsedTakeoff: 0, repsUsedLanding: 0 }
  if (!(bodyWeightLb > 0) || !(handLoadFraction > 0)) return empty
  const m = bodyWeightLb * LB_TO_KG * handLoadFraction
  const takeoff: number[] = []
  const landing: number[] = []
  for (const r of reps) {
    if (!(r.flightSec > 0)) continue
    const v = (G * r.flightSec) / 2
    if (r.propulsionDurationSec != null && r.propulsionDurationSec > 0) takeoff.push(m * (v / r.propulsionDurationSec + G))
    if (r.loweringDurationSec != null && r.loweringDurationSec > 0) landing.push(m * (v / r.loweringDurationSec + G))
  }
  const avgTakeoffForceN = mean(takeoff)
  return {
    avgTakeoffForceN,
    avgLandingForceN: mean(landing),
    takeoffNPerLb: avgTakeoffForceN != null ? (avgTakeoffForceN * PEAK_FACTOR) / bodyWeightLb : undefined,
    repsUsedTakeoff: takeoff.length,
    repsUsedLanding: landing.length,
  }
}

export type PushupVelocityEstimate =
  | { ok: true; mph: number; lowMph: number; highMph: number; takeoffNPerLb: number }
  | { ok: false; reason: 'no_force' | 'outside_range'; takeoffNPerLb?: number }

export function predictPushupVelocity(takeoffNPerLb: number | undefined): PushupVelocityEstimate {
  const M = PUSHUP_VELOCITY_MODEL
  if (takeoffNPerLb == null || !isFinite(takeoffNPerLb)) return { ok: false, reason: 'no_force' }
  if (takeoffNPerLb < M.validNPerLbMin || takeoffNPerLb > M.validNPerLbMax) return { ok: false, reason: 'outside_range', takeoffNPerLb }
  const mph = M.intercept + M.slopeMphPerNPerLb * takeoffNPerLb
  return { ok: true, mph, lowMph: mph - M.typicalErrorMph, highMph: mph + M.typicalErrorMph, takeoffNPerLb }
}
