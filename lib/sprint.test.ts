import { describe, it, expect } from 'vitest'
import { sprintResult, timeDifference, sprintCsv } from './sprint'

describe('sprintResult', () => {
  it('gives real time, yards per second and mph (240 fps clip = 8x slow-mo)', () => {
    // 10 yards, 14.4 video seconds / 8 = 1.8 real seconds
    const r = sprintResult(2, 16.4, 10, 240)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.timeSec).toBeCloseTo(1.8, 6)
      expect(r.yardsPerSec).toBeCloseTo(5.5556, 3)
      expect(r.mph).toBeCloseTo(11.36, 2) // 5.5556 yd/s = 16.667 ft/s; x 3600 / 5280
    }
  })
  it('treats 30 fps as real time', () => {
    const r = sprintResult(0, 4, 20, 30)
    expect(r.ok && r.timeSec).toBeCloseTo(4, 6)
  })
  it('refuses a finish that is not after the start, or a missing distance', () => {
    expect(sprintResult(5, 5, 10, 30).ok).toBe(false)
    expect(sprintResult(5, 4, 10, 30).ok).toBe(false)
    expect(sprintResult(0, 1, 0, 30).ok).toBe(false)
    expect(sprintResult(0, 1, NaN, 30).ok).toBe(false)
  })
})

describe('timeDifference', () => {
  it('is signed against the trusted time', () => {
    expect(timeDifference(1.85, 1.8)).toBeCloseTo(0.05, 6)
    expect(timeDifference(1.75, 1.8)).toBeCloseTo(-0.05, 6)
    expect(timeDifference(1.8, 0)).toBeNull()
  })
})

describe('sprintCsv', () => {
  it('writes a header and one row per run', () => {
    const csv = sprintCsv(
      [{ run: 1, result: { ok: true, timeSec: 1.8, yardsPerSec: 5.5556, mph: 12.6 }, referenceSec: 1.75 }],
      { yards: 10, captureFps: 240 },
    )
    const [head, row] = csv.split('\n')
    expect(head.startsWith('run,yards,time_s')).toBe(true)
    expect(row).toBe('1,10,1.800,5.56,12.60,1.75,0.050,240')
  })
})
