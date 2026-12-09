// Sprint time from a video: the frame the athlete starts and the frame they reach the finish line,
// over a known distance in YARDS (the app measures sprints in yards).
//
// Time is real time: video time divided by the slow-motion factor (lib/slowMotion.ts).
// This reports a measurement only. It is not a score and has no pass or fail line.
import { videoToRealSec } from './slowMotion'

export const FEET_PER_YARD = 3
export const FEET_PER_MILE = 5280

export type SprintResult =
  | { ok: true; timeSec: number; yardsPerSec: number; mph: number }
  | { ok: false; reason: string }

export function sprintResult(startVideoSec: number, finishVideoSec: number, yards: number, captureFps: number): SprintResult {
  if (!Number.isFinite(yards) || yards <= 0) return { ok: false, reason: 'Enter the distance in yards.' }
  const timeSec = videoToRealSec(finishVideoSec - startVideoSec, captureFps)
  if (!(timeSec > 0)) return { ok: false, reason: 'The finish has to come after the start.' }
  const yardsPerSec = yards / timeSec
  return { ok: true, timeSec, yardsPerSec, mph: (yardsPerSec * FEET_PER_YARD * 3600) / FEET_PER_MILE }
}

/** Signed difference between the video time and a trusted time (stopwatch or timing gates), in seconds. */
export function timeDifference(videoTimeSec: number, referenceSec: number): number | null {
  if (!Number.isFinite(videoTimeSec) || !Number.isFinite(referenceSec) || referenceSec <= 0) return null
  return videoTimeSec - referenceSec
}

export function sprintCsv(
  rows: { run: number; result: SprintResult; referenceSec?: number | null }[],
  meta: { yards: number; captureFps: number },
): string {
  const head = 'run,yards,time_s,yards_per_s,mph,reference_time_s,difference_s,capture_fps'
  const lines = rows.map(({ run, result, referenceSec }) => {
    if (!result.ok) return `${run},${meta.yards},,,,${referenceSec ?? ''},,${meta.captureFps}`
    const d = referenceSec != null ? timeDifference(result.timeSec, referenceSec) : null
    return [run, meta.yards, result.timeSec.toFixed(3), result.yardsPerSec.toFixed(2), result.mph.toFixed(2),
      referenceSec ?? '', d != null ? d.toFixed(3) : '', meta.captureFps].join(',')
  })
  return [head, ...lines].join('\n')
}
