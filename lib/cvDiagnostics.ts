// Numbers and plain-text report for the coach-only iPhone computer-vision test page (app/cv-test).
// The page measures how fast the pose model runs on the device in the coach's hand; these helpers
// only summarise those timings. Nothing here decides whether computer vision is "good enough": that
// call needs the real numbers from a real iPhone.

export type TimingStats = { n: number; avg: number; median: number; p95: number; max: number }

/** Summary of a list of millisecond timings. Null for an empty list. */
export function summarizeTimings(values: number[]): TimingStats | null {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const at = (p: number) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))]
  const avg = v.reduce((a, b) => a + b, 0) / v.length
  const mid = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2
  return { n: v.length, avg, median: mid, p95: at(0.95), max: v[v.length - 1] }
}

/** Frames in a clip on its own video clock. iPhone slow-mo files step at 30 frames per video second. */
export function clipFrameCount(durationVideoSec: number, playbackFps = 30): number {
  return Number.isFinite(durationVideoSec) && durationVideoSec > 0 ? Math.round(durationVideoSec * playbackFps) : 0
}

/** Seconds to run the model on every frame of a clip, from the average per-frame cost. */
export function estimateFullClipSeconds(frames: number, avgMsPerFrame: number): number | null {
  if (!(frames > 0) || !Number.isFinite(avgMsPerFrame) || avgMsPerFrame <= 0) return null
  return (frames * avgMsPerFrame) / 1000
}

export type DiagnosticResult = {
  userAgent: string
  screen: string
  cores: number | null
  memoryGb: number | null
  libraryLoadMs: number | null
  modelLoadMs: number | null
  delegate: 'GPU' | 'CPU' | null
  loadError: string | null
  clip: { name: string; sizeMb: number; width: number; height: number; durationSec: number } | null
  sampled: number
  poseFoundPct: number | null
  seek: TimingStats | null
  inference: TimingStats | null
  fullClipFrames: number
  fullClipEstimateSec: number | null
  runError: string | null
  previousRunUnfinished: boolean
  who?: string
}

const f = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? 'n/a' : x.toFixed(d))
const stats = (s: TimingStats | null) => (s ? `avg ${f(s.avg)} ms, median ${f(s.median)}, slowest ${f(s.max)} (n=${s.n})` : 'n/a')

/** Plain-text report the coach can paste back for review. */
export function formatReport(r: DiagnosticResult): string {
  const lines = [
    'iPhone computer-vision test',
    ...(r.who ? [`Name: ${r.who}`] : []),
    `Device: ${r.userAgent}`,
    `Screen: ${r.screen}; cores: ${f(r.cores)}; memory (GB, if the browser says): ${f(r.memoryGb)}`,
    '',
    `Library download: ${f(r.libraryLoadMs)} ms`,
    `Pose model start: ${f(r.modelLoadMs)} ms, running on ${r.delegate ?? 'n/a'}`,
    r.loadError ? `LOAD ERROR: ${r.loadError}` : 'Load: OK',
    '',
  ]
  if (r.clip) {
    lines.push(
      `Clip: ${r.clip.name}, ${f(r.clip.sizeMb, 1)} MB, ${r.clip.width}x${r.clip.height}, ${f(r.clip.durationSec, 2)} s on its own clock`,
      `Frames tested: ${r.sampled}; body found in ${f(r.poseFoundPct)}% of them`,
      `Jumping to a frame: ${stats(r.seek)}`,
      `Pose model per frame: ${stats(r.inference)}`,
      `Every frame of this clip (${r.fullClipFrames}) would take about ${f(r.fullClipEstimateSec, 0)} s`,
    )
  } else {
    lines.push('No clip tested.')
  }
  if (r.runError) lines.push(`RUN ERROR: ${r.runError}`)
  if (r.previousRunUnfinished) lines.push('NOTE: a previous test in this tab never finished (the page reloaded or crashed, often memory).')
  return lines.join('\n')
}
