import { describe, it, expect } from 'vitest'
import {
  sampleFromLandmarks, groundAndScale, suggestJumps, suggestSprint, frameTime,
  type FrameSample, type Landmark,
} from './poseSignals'

const lm = (over: Record<number, Partial<Landmark>> = {}): Landmark[] =>
  Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: 0.5, visibility: 1, ...(over[i] ?? {}) }))

describe('sampleFromLandmarks', () => {
  it('uses the lower foot, the nose, and the middle of the hips', () => {
    const s = sampleFromLandmarks(7, lm({ 0: { y: 0.2 }, 23: { x: 0.4 }, 24: { x: 0.6 }, 27: { y: 0.85 }, 28: { y: 0.9 } }))!
    expect(s).toEqual({ frame: 7, footY: 0.9, noseY: 0.2, hipX: 0.5 })
  })
  it('uses the toe or heel when it is lower than the ankle and the model is sure of it', () => {
    const s = sampleFromLandmarks(1, lm({ 27: { y: 0.8 }, 28: { y: 0.8 }, 31: { y: 0.93 }, 30: { y: 0.88 } }))!
    expect(s.footY).toBe(0.93)
  })
  it('ignores toe and heel points the model is unsure of, and falls back to the ankles', () => {
    const s = sampleFromLandmarks(1, lm({ 27: { y: 0.8 }, 28: { y: 0.82 }, 31: { y: 0.99, visibility: 0.1 }, 32: { y: 0.99, visibility: undefined } }))!
    expect(s.footY).toBe(0.82)
  })
  it('gives up on missing or unsure points', () => {
    expect(sampleFromLandmarks(0, null)).toBeNull()
    expect(sampleFromLandmarks(0, lm().slice(0, 20))).toBeNull()
    expect(sampleFromLandmarks(0, lm({ 27: { visibility: 0.1 } }))).toBeNull()
    expect(sampleFromLandmarks(0, lm({ 28: { y: NaN } }))).toBeNull()
  })
})

describe('groundAndScale', () => {
  it('finds the floor and the body height', () => {
    const samples: FrameSample[] = Array.from({ length: 20 }, (_, f) => ({ frame: f, footY: 0.9, noseY: 0.2, hipX: 0.5 }))
    const gs = groundAndScale(samples)!
    expect(gs.groundY).toBeCloseTo(0.9, 6)
    expect(gs.bodyScale).toBeCloseTo(0.7, 6)
  })
  it('needs enough readings', () => {
    expect(groundAndScale([])).toBeNull()
  })
})

// A made-up athlete: feet on the floor (y 0.9), a parabolic jump between frames 40 and 60.
const jumpMeasure = (calls?: number[]) => async (f: number): Promise<FrameSample | null> => {
  calls?.push(f)
  const up = f > 40 && f < 60 ? 0.1 * (1 - ((f - 50) / 10) ** 2) : 0
  return { frame: f, footY: 0.9 - up, noseY: 0.2 - up, hipX: 0.5 }
}

describe('suggestJumps', () => {
  it('finds takeoff (last frame on the floor) and landing (first frame back down) to the frame', async () => {
    const r = await suggestJumps(120, jumpMeasure())
    expect(r.jumps).toHaveLength(1)
    // Feet are above the starting threshold from frame 42 through 58: takeoff 41, landing 59.
    expect(r.jumps[0].takeoffFrame).toBe(41)
    expect(r.jumps[0].landingFrame).toBe(59)
    expect(r.jumps[0].flightFrames).toBe(18)
    expect(r.note).toBeNull()
  })
  it('gets the same answer whatever the coarse step', async () => {
    for (const coarseStep of [1, 2, 3, 5]) {
      const r = await suggestJumps(120, jumpMeasure(), { coarseStep })
      expect([r.jumps[0]?.takeoffFrame, r.jumps[0]?.landingFrame]).toEqual([41, 59])
    }
  })
  it('only measures a fraction of the frames', async () => {
    const calls: number[] = []
    await suggestJumps(120, jumpMeasure(calls))
    expect(calls.length).toBeLessThan(120 * 0.6)
  })
  it('finds two jumps in one clip', async () => {
    const two = async (f: number): Promise<FrameSample | null> => {
      const up = (f > 40 && f < 60 ? 0.1 * (1 - ((f - 50) / 10) ** 2) : 0) + (f > 90 && f < 110 ? 0.1 * (1 - ((f - 100) / 10) ** 2) : 0)
      return { frame: f, footY: 0.9 - up, noseY: 0.2 - up, hipX: 0.5 }
    }
    const r = await suggestJumps(150, two)
    expect(r.jumps.map(j => [j.takeoffFrame, j.landingFrame])).toEqual([[41, 59], [91, 109]])
  })
  it('says so when there is no jump or no body', async () => {
    const still = async (f: number): Promise<FrameSample | null> => ({ frame: f, footY: 0.9, noseY: 0.2, hipX: 0.5 })
    const none = await suggestJumps(60, still)
    expect(none.jumps).toEqual([])
    expect(none.note).toMatch(/No jump/)
    const blind = await suggestJumps(60, async () => null)
    expect(blind.note).toMatch(/not found/)
  })
  it('can be cancelled', async () => {
    const r = await suggestJumps(120, jumpMeasure(), { shouldCancel: () => true })
    expect(r.jumps).toEqual([])
    expect(r.note).toBe('Stopped.')
  })
})

// A made-up runner: still until frame 30, then moving right 0.01 per frame.
const runMeasure = (dir: 1 | -1 = 1) => async (f: number): Promise<FrameSample | null> => ({
  frame: f, footY: 0.9, noseY: 0.2, hipX: 0.3 + dir * 0.01 * Math.max(0, f - 30),
})

describe('suggestSprint', () => {
  it('finds the start and the finish-line frame, running right', async () => {
    const r = await suggestSprint(120, runMeasure(1), 0.7)
    // Hips move more than 0.02 x 0.7 = 0.014 from frame 32 on; the line at 0.7 is reached at frame 70.
    expect(r.startFrame).toBe(32)
    expect(r.finishFrame).toBe(70)
    expect(r.direction).toBe(1)
  })
  it('works running left', async () => {
    const r = await suggestSprint(120, runMeasure(-1), 0.0)
    expect(r.direction).toBe(-1)
    expect(r.startFrame).toBe(32)
    expect(r.finishFrame).toBe(60)
  })
  it('gives no finish when the line is never reached, and says so', async () => {
    const r = await suggestSprint(60, runMeasure(1), 0.95)
    expect(r.finishFrame).toBeNull()
    expect(r.note).toMatch(/never reached/)
  })
  it('works without a finish line', async () => {
    const r = await suggestSprint(120, runMeasure(1), null)
    expect(r.startFrame).toBe(32)
    expect(r.finishFrame).toBeNull()
  })
  it('says so when the runner does not move', async () => {
    const r = await suggestSprint(60, async f => ({ frame: f, footY: 0.9, noseY: 0.2, hipX: 0.5 }), 0.8)
    expect(r.direction).toBeNull()
    expect(r.note).toMatch(/did not seem to move/)
  })
})

describe('frameTime', () => {
  it('lands mid-frame like the hand tools', () => {
    expect(frameTime(0)).toBeCloseTo(0.5 / 30, 10)
    expect(frameTime(30)).toBeCloseTo(30.5 / 30, 10)
  })
})
