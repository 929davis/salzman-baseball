import { describe, it, expect } from 'vitest'
import {
  LM, MOBILITY_MEASURES, findMeasure, readAngle, toPixelPoints, trunkDirectionDeg, angularDifference, circularMeanDeg,
  trunkShift, findPeakHold, suggestRating, packPose, ghostPoints, angleChange, type Landmark,
} from './mobility'

// A 33-point pose with everything at the middle, then specific joints placed (in 0..1 picture fractions).
function pose(over: Record<number, [number, number]>): Landmark[] {
  const lms: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
  for (const [k, [x, y]] of Object.entries(over)) lms[Number(k)] = { x, y, visibility: 1 }
  return lms
}
const sq = (lms: Landmark[]) => toPixelPoints(lms, 1000, 1000) // square picture: fractions = pixels / 1000

describe('overhead reach (lat length)', () => {
  const mv = findMeasure('lat_length')!.movements[0]
  it('reads 0 degrees with the arm down by the side and 180 straight overhead', () => {
    const down = sq(pose({ [LM.rHip]: [0.5, 0.8], [LM.rShoulder]: [0.5, 0.4], [LM.rElbow]: [0.5, 0.6] }))
    const up = sq(pose({ [LM.rHip]: [0.5, 0.8], [LM.rShoulder]: [0.5, 0.4], [LM.rElbow]: [0.5, 0.2] }))
    expect(readAngle(mv, 'right', down)!).toBeCloseTo(0, 5)
    expect(readAngle(mv, 'right', up)!).toBeCloseTo(180, 5)
  })
  it('reads 90 degrees with the arm straight out in front', () => {
    const out = sq(pose({ [LM.lHip]: [0.5, 0.8], [LM.lShoulder]: [0.5, 0.4], [LM.lElbow]: [0.8, 0.4] }))
    expect(readAngle(mv, 'left', out)!).toBeCloseTo(90, 5)
  })
  it('is not fooled by a wide picture: it uses pixels, not 0..1 fractions', () => {
    const lms = pose({ [LM.rHip]: [0.5, 0.8], [LM.rShoulder]: [0.5, 0.4], [LM.rElbow]: [0.7, 0.4] })
    // 0.2 across in a 2000-wide picture = 400 px; 0.4 down in 1000 tall = 400 px: a square corner.
    expect(readAngle(mv, 'right', toPixelPoints(lms, 2000, 1000))!).toBeCloseTo(90, 5)
  })
  it('gives nothing when a needed joint is hidden', () => {
    const lms = pose({ [LM.rHip]: [0.5, 0.8], [LM.rShoulder]: [0.5, 0.4], [LM.rElbow]: [0.5, 0.2] })
    lms[LM.rElbow].visibility = 0.2
    expect(readAngle(mv, 'right', sq(lms))).toBeNull()
    expect(readAngle(mv, 'right', null)).toBeNull()
  })
})

describe('forearm and shin angles', () => {
  it('forearm pointing straight up is 0, flat is 90', () => {
    const mv = findMeasure('shoulder_90_90')!.movements[0]
    expect(readAngle(mv, 'right', sq(pose({ [LM.rElbow]: [0.5, 0.5], [LM.rWrist]: [0.5, 0.2] })))!).toBeCloseTo(0, 5)
    expect(readAngle(mv, 'right', sq(pose({ [LM.rElbow]: [0.5, 0.5], [LM.rWrist]: [0.8, 0.5] })))!).toBeCloseTo(90, 5)
    expect(readAngle(mv, 'right', sq(pose({ [LM.rElbow]: [0.5, 0.5], [LM.rWrist]: [0.2, 0.5] })))!).toBeCloseTo(90, 5)
  })
  it('lower leg hanging straight down is 0', () => {
    const mv = findMeasure('lower_quarter_rotation')!.movements[0]
    expect(readAngle(mv, 'left', sq(pose({ [LM.lKnee]: [0.5, 0.5], [LM.lAnkle]: [0.5, 0.8] })))!).toBeCloseTo(0, 5)
    expect(readAngle(mv, 'left', sq(pose({ [LM.lKnee]: [0.5, 0.5], [LM.lAnkle]: [0.7, 0.7] })))!).toBeCloseTo(45, 5)
  })
  it('covers exactly the three screens a flat camera can read', () => {
    expect(MOBILITY_MEASURES.map(m => m.screenKey)).toEqual(['lat_length', 'shoulder_90_90', 'lower_quarter_rotation'])
  })
})

describe('body lean', () => {
  it('measures direction and the smallest turn between two directions', () => {
    expect(angularDifference(170, -170)).toBeCloseTo(20, 5)
    expect(angularDifference(10, 10)).toBe(0)
    expect(angularDifference(0, 180)).toBeCloseTo(180, 5)
  })
  it('averages directions across the wrap', () => {
    expect(Math.abs(circularMeanDeg([179, -179])!)).toBeCloseTo(180, 3)
    expect(circularMeanDeg([])).toBeNull()
  })
  it('flags a lean over the starting value and not under it', () => {
    expect(trunkShift(0, 4)).toEqual({ shiftDeg: 4, flagged: false })
    expect(trunkShift(0, 9)).toEqual({ shiftDeg: 9, flagged: true })
    expect(trunkShift(null, 9)).toBeNull()
  })
  it('reads the trunk direction from the hips to the shoulders', () => {
    const up = sq(pose({ [LM.lShoulder]: [0.5, 0.3], [LM.rShoulder]: [0.5, 0.3], [LM.lHip]: [0.5, 0.6], [LM.rHip]: [0.5, 0.6] }))
    expect(trunkDirectionDeg(up)!).toBeCloseTo(-90, 5) // up the screen
  })
})

describe('findPeakHold', () => {
  const series = (vals: (number | null)[], dt = 0.1) => vals.map((angle, i) => ({ t: i * dt, angle }))
  it('picks the highest steady hold, not a single spike', () => {
    const vals = [10, 40, 80, 120, 150, 151, 150, 152, 151, 150, 151, 152, 151, 150, 151, 150, 151, 100, 60]
    const hold = findPeakHold(series(vals))!
    expect(hold.held).toBe(true)
    expect(hold.angle).toBeGreaterThan(149)
    expect(hold.angle).toBeLessThan(153)
    expect(hold.endT - hold.startT).toBeGreaterThanOrEqual(1)
  })
  it('prefers the higher of two holds', () => {
    const low = Array(12).fill(90), high = Array(12).fill(130)
    const hold = findPeakHold(series([...low, 100, ...high]))!
    expect(hold.angle).toBeCloseTo(130, 5)
  })
  it('falls back to the highest reading and says nothing was held', () => {
    const hold = findPeakHold(series([10, 30, 60, 90, 120, 90, 60, 30]))!
    expect(hold.held).toBe(false)
    expect(hold.angle).toBe(120)
  })
  it('does not count a hold across missing readings', () => {
    const vals = [100, 100, 100, 100, 100, null, null, null, null, 100, 100, 100, 100, 100]
    expect(findPeakHold(series(vals))!.held).toBe(false)
  })
  it('is null with no readings', () => {
    expect(findPeakHold([])).toBeNull()
    expect(findPeakHold(series([null, null]))).toBeNull()
  })
})

describe('rating', () => {
  it('suggests nothing until cutoffs exist', () => {
    expect(suggestRating('lat_length.overhead_reach', 170)).toBeNull()
  })
  it('uses cutoffs when they are supplied', () => {
    const c = { x: { pass: 150, limited: 120 } }
    expect(suggestRating('x', 160, c)).toBe('Pass')
    expect(suggestRating('x', 130, c)).toBe('Limited')
    expect(suggestRating('x', 100, c)).toBe('Fail')
  })
})

describe('ghost outline', () => {
  const lms = (dx: number, dy: number, s = 1) => pose({
    [LM.lShoulder]: [0.4 * s + dx, 0.3 * s + dy], [LM.rShoulder]: [0.6 * s + dx, 0.3 * s + dy],
    [LM.lHip]: [0.4 * s + dx, 0.6 * s + dy], [LM.rHip]: [0.6 * s + dx, 0.6 * s + dy],
  })
  it('puts last time on the same joint as today', () => {
    const prev = packPose(lms(0, 0), 1000, 1000)!, cur = packPose(lms(0.1, 0.05), 1000, 1000)!
    const g = ghostPoints(prev, cur, LM.rShoulder)!
    expect(g[LM.rShoulder].x).toBeCloseTo(cur.pts[String(LM.rShoulder)][0], 5)
    expect(g[LM.rShoulder].y).toBeCloseTo(cur.pts[String(LM.rShoulder)][1], 5)
    // same size, so the other joints line up too
    expect(g[LM.lHip].x).toBeCloseTo(cur.pts[String(LM.lHip)][0], 3)
  })
  it('scales by trunk length when the camera was nearer or farther', () => {
    const prev = packPose(lms(0, 0, 1), 1000, 1000)!, cur = packPose(lms(0, 0, 0.5), 1000, 1000)!
    const g = ghostPoints(prev, cur, LM.rShoulder)!
    expect(g[LM.lHip].y).toBeCloseTo(cur.pts[String(LM.lHip)][1], 2)
  })
  it('gives up cleanly on missing data', () => {
    expect(packPose([], 1000, 1000)).toBeNull()
    expect(ghostPoints({ aspect: 1, pts: {} }, { aspect: 1, pts: {} }, LM.rShoulder)).toBeNull()
  })
  it('reports the change in whole degrees', () => {
    expect(angleChange(171.4, 160.2)).toBe(11)
    expect(angleChange(150, 160)).toBe(-10)
  })
})
