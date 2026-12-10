// Automatic SUGGESTIONS for jump and sprint frames, from body-tracking (pose) readings of a video.
// A suggestion only places a marker; the coach or athlete checks it against the video and moves it by
// hand. Nothing here is a measurement on its own, and nothing is shown as a result without that check.
//
// The numbers named *_FRACTION below are STARTING VALUES, NOT TESTED on real clips. They are meant to
// be tuned from real data. Every suggestion that gets corrected by hand is exactly that data.
//
// Everything is in frames of the video's own clock (30 per video second; an iPhone 240 fps slow-mo
// clip steps one real 1/240 s per frame). A frame's time is (frame + 0.5) / 30, the same convention
// the frame-stepping tools use, so a suggestion lands where a hand-marked frame would.

export const PLAYBACK_FPS = 30
export const frameTime = (frame: number) => (frame + 0.5) / PLAYBACK_FPS

// MediaPipe pose landmark numbers.
const NOSE = 0, L_HIP = 23, R_HIP = 24, L_ANKLE = 27, R_ANKLE = 28

export const MIN_VISIBILITY = 0.5   // starting value, untested: ignore points the model is unsure of
export const AIRBORNE_FRACTION = 0.03 // starting value, untested: feet this far (x body height) above the floor = in the air
export const START_MOVE_FRACTION = 0.02 // starting value, untested: hips moved this far (x body height) = started moving
export const COARSE_STEP = 3        // look at every 3rd frame first, then refine near the events

export type Landmark = { x: number; y: number; visibility?: number }

/** What one frame tells us. Coordinates are 0..1 across the picture; y grows downward. */
export type FrameSample = { frame: number; footY: number; noseY: number; hipX: number }

// Heel and toe points. The ankle sits above the sole, and the toes are the last part to leave the floor
// and the first to touch it, so the lowest of ankle, heel and toe marks takeoff and landing more closely
// than the ankle alone. They are used only when the model is sure of them; otherwise it is the ankles,
// exactly as before. NOT YET CHECKED against hand-marked frames on real clips.
const L_HEEL = 29, R_HEEL = 30, L_TOE = 31, R_TOE = 32

function lowestFootY(lms: Landmark[]): number {
  let y = Math.max(lms[L_ANKLE].y, lms[R_ANKLE].y)
  for (const i of [L_HEEL, R_HEEL, L_TOE, R_TOE]) {
    const p = lms[i]
    if (p && Number.isFinite(p.y) && Number.isFinite(p.x) && p.visibility != null && p.visibility >= MIN_VISIBILITY) y = Math.max(y, p.y)
  }
  return y
}

export function sampleFromLandmarks(frame: number, lms: Landmark[] | undefined | null): FrameSample | null {
  if (!lms || lms.length <= R_ANKLE) return null
  for (const i of [NOSE, L_HIP, R_HIP, L_ANKLE, R_ANKLE]) {
    const p = lms[i]
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
    if (p.visibility != null && p.visibility < MIN_VISIBILITY) return null
  }
  return {
    frame,
    footY: lowestFootY(lms), // the lowest foot point: every foot point on both feet must lift for a jump
    noseY: lms[NOSE].y,
    hipX: (lms[L_HIP].x + lms[R_HIP].x) / 2,
  }
}

function quantile(sortedAsc: number[], q: number): number {
  const i = Math.min(sortedAsc.length - 1, Math.max(0, Math.round(q * (sortedAsc.length - 1))))
  return sortedAsc[i]
}

/** Where the floor is (lowest foot position, seen most of the time) and roughly how tall the athlete looks. */
export function groundAndScale(samples: FrameSample[]): { groundY: number; bodyScale: number } | null {
  if (samples.length < 5) return null
  const feet = samples.map(s => s.footY).sort((a, b) => a - b)
  const heights = samples.map(s => s.footY - s.noseY).sort((a, b) => a - b)
  const bodyScale = quantile(heights, 0.5)
  if (!(bodyScale > 0.05)) return null
  return { groundY: quantile(feet, 0.8), bodyScale }
}

export type Measure = (frame: number) => Promise<FrameSample | null>
export type SuggestOptions = {
  coarseStep?: number
  onProgress?: (done: number, total: number) => void
  shouldCancel?: () => boolean
}

export type JumpSuggestion = { takeoffFrame: number; landingFrame: number; flightFrames: number }
export type JumpResult = { jumps: JumpSuggestion[]; note: string | null }

/**
 * Finds jumps. Takeoff = the last frame with a foot still on the floor; landing = the first frame the
 * feet are back down. The same meaning the hand-marking tools use.
 */
export async function suggestJumps(totalFrames: number, measure: Measure, opts: SuggestOptions = {}): Promise<JumpResult> {
  const step = Math.max(1, opts.coarseStep ?? COARSE_STEP)
  const coarseFrames: number[] = []
  for (let f = 0; f < totalFrames; f += step) coarseFrames.push(f)
  const coarse: FrameSample[] = []
  for (let i = 0; i < coarseFrames.length; i++) {
    if (opts.shouldCancel?.()) return { jumps: [], note: 'Stopped.' }
    const s = await measure(coarseFrames[i])
    if (s) coarse.push(s)
    opts.onProgress?.(i + 1, coarseFrames.length)
  }
  const gs = groundAndScale(coarse)
  if (!gs) return { jumps: [], note: 'The body was not found clearly enough in this clip.' }
  const airborne = (s: FrameSample) => (gs.groundY - s.footY) / gs.bodyScale > AIRBORNE_FRACTION

  // Runs of airborne coarse samples, with the grounded sample on each side.
  const jumps: JumpSuggestion[] = []
  let i = 0
  while (i < coarse.length) {
    if (!airborne(coarse[i])) { i++; continue }
    let j = i
    while (j + 1 < coarse.length && airborne(coarse[j + 1])) j++
    const before = coarse[i - 1]
    const after = coarse[j + 1]
    if (before && after && j > i) { // needs ground on both sides and at least two airborne samples
      let takeoff = coarse[i].frame - 1
      for (let f = before.frame + 1; f < coarse[i].frame; f++) {
        const s = await measure(f)
        if (s && airborne(s)) { takeoff = f - 1; break }
        takeoff = f
      }
      let landing = after.frame
      for (let f = coarse[j].frame + 1; f < after.frame; f++) {
        const s = await measure(f)
        if (s && !airborne(s)) { landing = f; break }
      }
      if (landing > takeoff) jumps.push({ takeoffFrame: takeoff, landingFrame: landing, flightFrames: landing - takeoff })
    }
    i = j + 1
  }
  return { jumps, note: jumps.length ? null : 'No jump was found. The athlete may be out of frame, or the clip may start or end mid-jump.' }
}

export type SprintSuggestion = { startFrame: number | null; finishFrame: number | null }
export type SprintResult = SprintSuggestion & { direction: 1 | -1 | null; note: string | null }

/**
 * Start = the first frame the hips have moved a small distance from where they began. Finish = the
 * first frame the hips reach the finish line the user tapped (finishX, 0..1 across the picture).
 */
export async function suggestSprint(
  totalFrames: number, measure: Measure, finishX: number | null, opts: SuggestOptions = {},
): Promise<SprintResult> {
  const step = Math.max(1, opts.coarseStep ?? COARSE_STEP)
  const coarseFrames: number[] = []
  for (let f = 0; f < totalFrames; f += step) coarseFrames.push(f)
  const coarse: FrameSample[] = []
  for (let i = 0; i < coarseFrames.length; i++) {
    if (opts.shouldCancel?.()) return { startFrame: null, finishFrame: null, direction: null, note: 'Stopped.' }
    const s = await measure(coarseFrames[i])
    if (s) coarse.push(s)
    opts.onProgress?.(i + 1, coarseFrames.length)
  }
  const gs = groundAndScale(coarse)
  if (!gs || coarse.length < 6) return { startFrame: null, finishFrame: null, direction: null, note: 'The runner was not found clearly enough in this clip.' }

  const x0 = [...coarse.slice(0, 5).map(s => s.hipX)].sort((a, b) => a - b)[2]
  const moved = (s: FrameSample) => Math.abs(s.hipX - x0) > START_MOVE_FRACTION * gs.bodyScale
  const last = coarse[coarse.length - 1]
  const direction: 1 | -1 | null = last.hipX === x0 ? null : last.hipX > x0 ? 1 : -1
  if (!direction) return { startFrame: null, finishFrame: null, direction: null, note: 'The runner did not seem to move across the picture.' }

  // Start: first coarse sample that has moved, then walk back through the frames before it.
  let startFrame: number | null = null
  const k = coarse.findIndex(s => moved(s) && Math.sign(s.hipX - x0) === direction)
  if (k > 0) {
    startFrame = coarse[k].frame
    for (let f = coarse[k - 1].frame + 1; f < coarse[k].frame; f++) {
      const s = await measure(f)
      if (s && moved(s) && Math.sign(s.hipX - x0) === direction) { startFrame = f; break }
    }
  }

  // Finish: first coarse sample at or past the line, then the first exact frame.
  let finishFrame: number | null = null
  if (finishX != null) {
    const past = (s: FrameSample) => (direction === 1 ? s.hipX >= finishX : s.hipX <= finishX)
    const c = coarse.findIndex(past)
    if (c > 0) {
      finishFrame = coarse[c].frame
      for (let f = coarse[c - 1].frame + 1; f < coarse[c].frame; f++) {
        const s = await measure(f)
        if (s && past(s)) { finishFrame = f; break }
      }
    }
  }
  const note = startFrame == null ? 'The start was not found automatically.' : finishX != null && finishFrame == null ? 'The runner never reached the finish line in this clip.' : null
  return { startFrame, finishFrame, direction, note }
}
