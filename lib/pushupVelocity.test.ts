import { describe, it, expect } from 'vitest'
import { estimatePushupForces, predictPushupVelocity, PUSHUP_VELOCITY_MODEL } from './pushupVelocity'

describe('estimatePushupForces', () => {
  const reps = [{ flightSec: 0.35, propulsionDurationSec: 0.12, loweringDurationSec: 0.15 }]
  it('matches the hand-worked example: 180 lb, 0.35 s flight, 0.12 s propulsion', () => {
    const e = estimatePushupForces(reps, 180)
    // m = 180*0.453592*0.66 = 53.89 kg; v = 9.81*0.35/2 = 1.7168 m/s; F = 53.89*(1.7168/0.12 + 9.81) = ~1,300 N
    expect(e.avgTakeoffForceN).toBeCloseTo(1300, -1)
    expect(e.takeoffNPerLb).toBeCloseTo(1300 / 180, 1)
  })
  it('computes landing force from the lowering time', () => {
    const e = estimatePushupForces(reps, 180)
    expect(e.avgLandingForceN).toBeCloseTo(53.89 * (1.7168 / 0.15 + 9.81), -1)
  })
  it('gives no force when the Bottom marker is missing, instead of inventing one', () => {
    const e = estimatePushupForces([{ flightSec: 0.35 }], 180)
    expect(e.avgTakeoffForceN).toBeUndefined()
    expect(e.avgLandingForceN).toBeUndefined()
    expect(e.repsUsedTakeoff).toBe(0)
  })
  it('averages only over reps that have the times', () => {
    const e = estimatePushupForces([...reps, { flightSec: 0.35 }], 180)
    expect(e.repsUsedTakeoff).toBe(1)
  })
  it('needs a body weight', () => {
    expect(estimatePushupForces(reps, 0).avgTakeoffForceN).toBeUndefined()
  })
})

describe('predictPushupVelocity', () => {
  it('uses the Driveline fit and a plus/minus typical error', () => {
    const p = predictPushupVelocity(6)
    expect(p.ok).toBe(true)
    if (p.ok) {
      expect(p.mph).toBeCloseTo(PUSHUP_VELOCITY_MODEL.intercept + 6 * PUSHUP_VELOCITY_MODEL.slopeMphPerNPerLb, 6)
      expect(p.highMph - p.lowMph).toBeCloseTo(2 * PUSHUP_VELOCITY_MODEL.typicalErrorMph, 6)
    }
  })
  it('does not extrapolate outside the range Driveline measured', () => {
    expect(predictPushupVelocity(2)).toEqual({ ok: false, reason: 'outside_range', takeoffNPerLb: 2 })
    expect(predictPushupVelocity(15).ok).toBe(false)
  })
  it('gives nothing when there is no force', () => {
    expect(predictPushupVelocity(undefined)).toEqual({ ok: false, reason: 'no_force' })
  })
})
