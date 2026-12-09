import { describe, it, expect } from 'vitest'
import { summarizeTimings, clipFrameCount, estimateFullClipSeconds, formatReport, type DiagnosticResult } from './cvDiagnostics'

describe('summarizeTimings', () => {
  it('summarises a list', () => {
    const s = summarizeTimings([10, 20, 30, 40, 100])!
    expect(s.n).toBe(5)
    expect(s.avg).toBe(40)
    expect(s.median).toBe(30)
    expect(s.max).toBe(100)
    expect(s.p95).toBe(100)
  })
  it('handles even-length lists and ignores bad numbers', () => {
    const s = summarizeTimings([10, 20, NaN, 30, 40])!
    expect(s.n).toBe(4)
    expect(s.median).toBe(25)
  })
  it('is null when empty', () => {
    expect(summarizeTimings([])).toBeNull()
  })
})

describe('clip estimates', () => {
  it('counts frames at 30 per video second', () => {
    expect(clipFrameCount(10)).toBe(300)
    expect(clipFrameCount(NaN)).toBe(0)
  })
  it('estimates total seconds from per-frame cost', () => {
    expect(estimateFullClipSeconds(300, 50)).toBe(15)
    expect(estimateFullClipSeconds(0, 50)).toBeNull()
    expect(estimateFullClipSeconds(300, 0)).toBeNull()
  })
})

describe('formatReport', () => {
  const base: DiagnosticResult = {
    userAgent: 'test UA', screen: '390x844', cores: 6, memoryGb: null,
    libraryLoadMs: 800, modelLoadMs: 2500, delegate: 'GPU', loadError: null,
    clip: { name: 'squat.mov', sizeMb: 120.4, width: 1920, height: 1080, durationSec: 12 },
    sampled: 40, poseFoundPct: 95, seek: summarizeTimings([30, 40]), inference: summarizeTimings([60, 80]),
    fullClipFrames: 360, fullClipEstimateSec: 25.2, runError: null, previousRunUnfinished: false,
  }
  it('writes the key numbers in plain text', () => {
    const t = formatReport(base)
    expect(t).toContain('running on GPU')
    expect(t).toContain('body found in 95% of them')
    expect(t).toContain('about 25 s')
    expect(t).toContain('Load: OK')
  })
  it('puts the name at the top when given, and leaves it out when not', () => {
    expect(formatReport({ ...base, who: 'Jake' }).split('\n')[1]).toBe('Name: Jake')
    expect(formatReport(base)).not.toContain('Name:')
  })
  it('shows errors and an unfinished previous run clearly', () => {
    const t = formatReport({ ...base, loadError: 'boom', runError: 'seek timed out', previousRunUnfinished: true, clip: null })
    expect(t).toContain('LOAD ERROR: boom')
    expect(t).toContain('RUN ERROR: seek timed out')
    expect(t).toContain('never finished')
    expect(t).toContain('No clip tested.')
  })
})
