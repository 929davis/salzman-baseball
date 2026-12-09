// Bar speed from a side-on video, measured by hand-marked taps (coach test version).
//
// Method (all three steps are taps on a paused frame):
//   1. Ruler: tap the top edge and the bottom edge of the plate. The plate's real size gives
//      pixels-per-centimetre. Vertical size is used because a camera that is a little off square
//      narrows a disc but never makes it shorter.
//   2. Each rep: tap the plate centre at the lowest point (just before the bar starts rising),
//      then tap the plate centre at the top (lockout).
//   3. Average speed up = distance the plate rose / real time it took.
//
// Time is real time: video time divided by the slow-motion factor (lib/slowMotion.ts).
// Nothing here is a threshold or a score. It reports measurements only.
import { videoToRealSec } from './slowMotion'

// A 45 lb Olympic plate is about 450 mm across. This is an assumption: iron plates vary a little
// by brand, so the screen lets the plate size be changed, and it should be measured with a tape.
export const PLATE_45LB_DIAMETER_CM = 45

export type Mark = { t: number; y: number } // t = video-clock seconds, y = pixel row in the video frame

export type RepMark = { bottom: Mark; top: Mark }

export type RepResult =
  | { ok: true; distanceCm: number; timeSec: number; avgSpeedMS: number }
  | { ok: false; reason: string }

/** Pixels per centimetre from the two plate-edge rows. Null if the taps are unusable. */
export function pxPerCm(plateTopY: number, plateBottomY: number, plateDiameterCm: number): number | null {
  const px = Math.abs(plateBottomY - plateTopY)
  if (!Number.isFinite(px) || px < 1) return null
  if (!Number.isFinite(plateDiameterCm) || plateDiameterCm <= 0) return null
  return px / plateDiameterCm
}

/** One rep's distance, time and average speed. y grows downward, so the bar rises as y gets smaller. */
export function repResult(rep: RepMark, scalePxPerCm: number, captureFps: number): RepResult {
  const risePx = rep.bottom.y - rep.top.y
  if (!(risePx > 0)) return { ok: false, reason: 'The top mark has to be higher on screen than the bottom mark.' }
  const timeSec = videoToRealSec(rep.top.t - rep.bottom.t, captureFps)
  if (!(timeSec > 0)) return { ok: false, reason: 'The top mark has to come after the bottom mark.' }
  const distanceCm = risePx / scalePxPerCm
  return { ok: true, distanceCm, timeSec, avgSpeedMS: distanceCm / 100 / timeSec }
}

export type SetSummary = { reps: number; avgOfReps: number; best: number; bestRep: number }

/** Average and best of the valid reps' average speeds. Null when there are none. */
export function summarizeSet(results: RepResult[]): SetSummary | null {
  const speeds = results.map(r => (r.ok ? r.avgSpeedMS : null))
  const valid = speeds.filter((s): s is number => s != null)
  if (!valid.length) return null
  const best = Math.max(...valid)
  return {
    reps: valid.length,
    avgOfReps: valid.reduce((a, b) => a + b, 0) / valid.length,
    best,
    bestRep: speeds.indexOf(best) + 1,
  }
}

/** Signed error of a measured number against a trusted one, as a percent of the trusted one. */
export function percentError(measured: number, truth: number): number | null {
  if (!Number.isFinite(measured) || !Number.isFinite(truth) || truth === 0) return null
  return ((measured - truth) / truth) * 100
}

/** CSV text of a set, for pasting into a spreadsheet during validation. */
export function setToCsv(
  rows: { rep: number; result: RepResult; tapeCm?: number | null }[],
  meta: { captureFps: number; plateDiameterCm: number },
): string {
  const head = 'rep,distance_cm,time_s,avg_speed_m_per_s,tape_distance_cm,distance_error_pct,capture_fps,plate_diameter_cm'
  const lines = rows.map(({ rep, result, tapeCm }) => {
    if (!result.ok) return `${rep},,,,${tapeCm ?? ''},,${meta.captureFps},${meta.plateDiameterCm}`
    const err = tapeCm != null ? percentError(result.distanceCm, tapeCm) : null
    return [
      rep, result.distanceCm.toFixed(1), result.timeSec.toFixed(4), result.avgSpeedMS.toFixed(3),
      tapeCm ?? '', err != null ? err.toFixed(1) : '', meta.captureFps, meta.plateDiameterCm,
    ].join(',')
  })
  return [head, ...lines].join('\n')
}
