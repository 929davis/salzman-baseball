import { describe, it, expect } from 'vitest'
import { pxPerCm, repResult, summarizeSet, percentError, setToCsv, PLATE_45LB_DIAMETER_CM } from './barSpeed'

describe('pxPerCm', () => {
  it('divides the plate height in pixels by its real size', () => {
    expect(pxPerCm(100, 550, 45)).toBe(10) // 450 px tall plate, 45 cm -> 10 px per cm
    expect(pxPerCm(550, 100, 45)).toBe(10) // tap order does not matter
  })
  it('rejects unusable taps and sizes', () => {
    expect(pxPerCm(100, 100, 45)).toBeNull()
    expect(pxPerCm(100, 200, 0)).toBeNull()
    expect(pxPerCm(NaN, 200, 45)).toBeNull()
  })
  it('uses 45 cm for a 45 lb plate by default', () => {
    expect(PLATE_45LB_DIAMETER_CM).toBe(45)
  })
})

describe('repResult', () => {
  // Plate is 10 px per cm. Bar rises 600 px = 60 cm.
  const rep = { bottom: { t: 1.0, y: 900 }, top: { t: 3.4, y: 300 } }

  it('gives distance, real time and average speed (240 fps clip = 8x slow-mo)', () => {
    const r = repResult(rep, 10, 240)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.distanceCm).toBeCloseTo(60, 6)
      expect(r.timeSec).toBeCloseTo(0.3, 6) // 2.4 video s / 8
      expect(r.avgSpeedMS).toBeCloseTo(2.0, 6) // 0.6 m / 0.3 s
    }
  })

  it('a wrong capture rate scales speed, which is why the screen shows it', () => {
    const r = repResult(rep, 10, 120)
    expect(r.ok && r.avgSpeedMS).toBeCloseTo(1.0, 6) // half the slow-mo factor -> half the speed
  })

  it('treats 30 fps as real time', () => {
    const r = repResult({ bottom: { t: 0, y: 500 }, top: { t: 1, y: 300 } }, 10, 30)
    expect(r.ok && r.timeSec).toBeCloseTo(1, 6)
    expect(r.ok && r.avgSpeedMS).toBeCloseTo(0.2, 6)
  })

  it('refuses a top mark that is not above the bottom mark', () => {
    const r = repResult({ bottom: { t: 0, y: 300 }, top: { t: 1, y: 500 } }, 10, 30)
    expect(r.ok).toBe(false)
  })

  it('refuses a top mark that is not after the bottom mark', () => {
    const r = repResult({ bottom: { t: 2, y: 500 }, top: { t: 1, y: 300 } }, 10, 30)
    expect(r.ok).toBe(false)
  })
})

describe('summarizeSet', () => {
  it('averages and finds the best valid rep', () => {
    const bad = { ok: false as const, reason: 'x' }
    const mk = (s: number) => ({ ok: true as const, distanceCm: 50, timeSec: 0.5, avgSpeedMS: s })
    const s = summarizeSet([mk(0.6), bad, mk(0.8), mk(0.7)])
    expect(s).toMatchObject({ reps: 3, best: 0.8, bestRep: 3 })
    expect(s?.avgOfReps).toBeCloseTo(0.7, 6)
  })
  it('is null with no valid reps', () => {
    expect(summarizeSet([])).toBeNull()
    expect(summarizeSet([{ ok: false, reason: 'x' }])).toBeNull()
  })
})

describe('percentError', () => {
  it('is signed, relative to the trusted number', () => {
    expect(percentError(52, 50)).toBeCloseTo(4, 6)
    expect(percentError(48, 50)).toBeCloseTo(-4, 6)
    expect(percentError(1, 0)).toBeNull()
  })
})

describe('setToCsv', () => {
  it('writes a header and one row per rep with the tape error', () => {
    const csv = setToCsv(
      [{ rep: 1, result: { ok: true, distanceCm: 55, timeSec: 0.5, avgSpeedMS: 1.1 }, tapeCm: 50 }],
      { captureFps: 240, plateDiameterCm: 45 },
    )
    const [head, row] = csv.split('\n')
    expect(head.startsWith('rep,distance_cm')).toBe(true)
    expect(row).toBe('1,55.0,0.5000,1.100,50,10.0,240,45')
  })
})
