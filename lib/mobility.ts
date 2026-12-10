// Measuring mobility range from a video with body tracking (pose). Pure math only: the browser parts
// (video, model, drawing) are in app/components/MobilityTool.tsx.
//
// Honest limits, kept in the open:
//  - One flat camera angle gives an ESTIMATE of a joint angle. It has not been checked against a
//    goniometer or protractor. Use it to see change from the athlete's own last test, not to compare
//    athletes, and not as a diagnosis.
//  - The numbers named STARTING VALUE below are untested starting points, to be tuned from real clips.
//  - Pass / Limited / Fail is chosen by a person. ROM_CUTOFFS is empty on purpose: no angle cutoffs
//    have been agreed or sourced, so the tool does not suggest a rating until they are filled in.

import { angleAt } from './angles'

export type Landmark = { x: number; y: number; visibility?: number }
export type Pt = { x: number; y: number }
export type Side = 'left' | 'right'
export type Rating = 'Pass' | 'Limited' | 'Fail'

// MediaPipe pose landmark numbers.
export const LM = {
  lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
} as const
const pick = (side: Side, l: number, r: number) => (side === 'left' ? l : r)

export const ROM_MIN_VISIBILITY = 0.6     // STARTING VALUE, untested: ignore points the model is unsure of
export const HOLD_SECONDS = 1             // STARTING VALUE: how long the end position must stay put
export const HOLD_RANGE_DEG = 3           // STARTING VALUE, untested: "stays put" = angle moves less than this
export const TRUNK_SHIFT_FLAG_DEG = 5     // STARTING VALUE, untested: body lean worth pointing out
export const SCAN_STEP_SEC = 0.1          // how often the scan looks at the video

/** Landmarks come as 0..1 fractions of the picture; angles need real pixel shapes or they come out skewed. */
export function toPixelPoints(lms: Landmark[], width: number, height: number): Landmark[] {
  return lms.map(p => ({ x: p.x * width, y: p.y * height, visibility: p.visibility }))
}

const angleBetween = (v: Pt, ref: Pt): number | null => {
  const m1 = Math.hypot(v.x, v.y), m2 = Math.hypot(ref.x, ref.y)
  if (!(m1 > 0) || !(m2 > 0)) return null
  const c = Math.max(-1, Math.min(1, (v.x * ref.x + v.y * ref.y) / (m1 * m2)))
  return (Math.acos(c) * 180) / Math.PI
}

export type Movement = {
  key: string
  label: string
  how: string
  vertex: (side: Side) => number              // the joint the ghost outline is anchored on
  points: (side: Side) => number[]            // landmarks that must be seen for a reading
  measure: (p: Landmark[], side: Side) => number | null // p is in PIXELS; bigger angle = more range
}
export type MobilityMeasure = {
  screenKey: string  // matches MOBILITY_SCREENS / the mobility_screens column
  label: string
  camera: string
  movements: Movement[]
}

const forearmFromUp: Movement['measure'] = (p, s) => {
  const e = p[pick(s, LM.lElbow, LM.rElbow)], w = p[pick(s, LM.lWrist, LM.rWrist)]
  return angleBetween({ x: w.x - e.x, y: w.y - e.y }, { x: 0, y: -1 })
}
const shinFromDown: Movement['measure'] = (p, s) => {
  const k = p[pick(s, LM.lKnee, LM.rKnee)], a = p[pick(s, LM.lAnkle, LM.rAnkle)]
  return angleBetween({ x: a.x - k.x, y: a.y - k.y }, { x: 0, y: 1 })
}

// Only the three screens that a flat camera can read as an angle. The other five (pelvic tilt, pelvic
// rotation, seated trunk rotation, torso rotation, single-leg balance) turn in a direction a single
// side or front camera cannot see, so they stay as Pass / Limited / Fail by eye.
export const MOBILITY_MEASURES: MobilityMeasure[] = [
  {
    screenKey: 'lat_length', label: 'Lat Length',
    camera: 'Lie on your back. Put the phone at your side, level, so it sees your whole body from the side. Raise the arm you are testing straight overhead as far as it goes, and hold it still.',
    movements: [{
      key: 'overhead_reach', label: 'Arm overhead',
      how: 'Angle between your trunk and your raised arm. 0° is the arm down by your side; 180° is straight overhead.',
      vertex: s => pick(s, LM.lShoulder, LM.rShoulder),
      points: s => [pick(s, LM.lHip, LM.rHip), pick(s, LM.lShoulder, LM.rShoulder), pick(s, LM.lElbow, LM.rElbow)],
      measure: (p, s) => angleAt(p[pick(s, LM.lHip, LM.rHip)], p[pick(s, LM.lShoulder, LM.rShoulder)], p[pick(s, LM.lElbow, LM.rElbow)]),
    }],
  },
  {
    screenKey: 'shoulder_90_90', label: '90/90 Shoulder',
    camera: 'Lie on your back with the arm straight out to the side and the elbow bent 90°, forearm pointing at the ceiling. Put the phone level at your head or feet so you see the forearm swing side to side. Hold at the end of each direction.',
    movements: [
      { key: 'external', label: 'Rotate back (external)',
        how: 'How far your forearm has tilted from straight up. 0° is pointing at the ceiling; 90° is flat.',
        vertex: s => pick(s, LM.lElbow, LM.rElbow),
        points: s => [pick(s, LM.lElbow, LM.rElbow), pick(s, LM.lWrist, LM.rWrist)],
        measure: forearmFromUp },
      { key: 'internal', label: 'Rotate forward (internal)',
        how: 'How far your forearm has tilted from straight up, the other way. 0° is pointing at the ceiling; 90° is flat.',
        vertex: s => pick(s, LM.lElbow, LM.rElbow),
        points: s => [pick(s, LM.lElbow, LM.rElbow), pick(s, LM.lWrist, LM.rWrist)],
        measure: forearmFromUp },
    ],
  },
  {
    screenKey: 'lower_quarter_rotation', label: 'Lower Quarter Rotation',
    camera: 'Sit tall on a bench with your knees together and feet off the floor. Put the phone level in front of you at knee height, so it sees both lower legs. Swing your lower legs and feet out, then in, and hold at the end of each.',
    movements: [
      { key: 'feet_out', label: 'Feet out',
        how: 'How far your lower leg has swung from straight down. 0° is straight down.',
        vertex: s => pick(s, LM.lKnee, LM.rKnee),
        points: s => [pick(s, LM.lKnee, LM.rKnee), pick(s, LM.lAnkle, LM.rAnkle)],
        measure: shinFromDown },
      { key: 'feet_in', label: 'Feet in',
        how: 'How far your lower leg has swung from straight down, the other way. 0° is straight down.',
        vertex: s => pick(s, LM.lKnee, LM.rKnee),
        points: s => [pick(s, LM.lKnee, LM.rKnee), pick(s, LM.lAnkle, LM.rAnkle)],
        measure: shinFromDown },
    ],
  },
]

export const findMeasure = (screenKey: string) => MOBILITY_MEASURES.find(m => m.screenKey === screenKey)

/** The angle for one movement on one frame, or null when a needed joint is hidden or unsure. */
export function readAngle(mv: Movement, side: Side, pixelLms: Landmark[] | null | undefined): number | null {
  if (!pixelLms || pixelLms.length < 29) return null
  for (const i of mv.points(side)) {
    const p = pixelLms[i]
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
    if (p.visibility != null && p.visibility < ROM_MIN_VISIBILITY) return null
  }
  const a = mv.measure(pixelLms, side)
  return a != null && Number.isFinite(a) ? a : null
}

// ---- body lean (compensation) --------------------------------------------------------------------

/** Direction of the trunk (hip middle to shoulder middle) in degrees. Works lying down or standing. */
export function trunkDirectionDeg(p: Landmark[] | null | undefined): number | null {
  if (!p || p.length < 25) return null
  const ids = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip]
  for (const i of ids) {
    const q = p[i]
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) return null
    if (q.visibility != null && q.visibility < ROM_MIN_VISIBILITY) return null
  }
  const sx = (p[LM.lShoulder].x + p[LM.rShoulder].x) / 2, sy = (p[LM.lShoulder].y + p[LM.rShoulder].y) / 2
  const hx = (p[LM.lHip].x + p[LM.rHip].x) / 2, hy = (p[LM.lHip].y + p[LM.rHip].y) / 2
  if (Math.hypot(sx - hx, sy - hy) === 0) return null
  return (Math.atan2(sy - hy, sx - hx) * 180) / Math.PI
}

/** Smallest turn between two directions, 0 to 180 degrees. */
export function angularDifference(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360 + 540) % 360 - 180)
  return d
}

/** Average of directions that may sit either side of the 180° wrap. */
export function circularMeanDeg(values: number[]): number | null {
  if (!values.length) return null
  let s = 0, c = 0
  for (const v of values) { s += Math.sin((v * Math.PI) / 180); c += Math.cos((v * Math.PI) / 180) }
  if (Math.hypot(s, c) < 1e-9) return null
  return (Math.atan2(s, c) * 180) / Math.PI
}

export type TrunkShift = { shiftDeg: number; flagged: boolean }
/** How far the trunk turned between the start of the clip and the held position. */
export function trunkShift(baselineDeg: number | null, holdDeg: number | null, flagDeg = TRUNK_SHIFT_FLAG_DEG): TrunkShift | null {
  if (baselineDeg == null || holdDeg == null) return null
  const shiftDeg = angularDifference(baselineDeg, holdDeg)
  return { shiftDeg, flagged: shiftDeg > flagDeg }
}

// ---- finding the end-range hold ------------------------------------------------------------------

export type AngleSample = { t: number; angle: number | null }
export type PeakHold = { startT: number; endT: number; angle: number; held: boolean }

/**
 * Finds the end position: the highest angle that stays within `rangeDeg` for `holdSec` seconds.
 * If nothing is held that long, falls back to the single highest reading and says so (held: false),
 * so the person knows to check the frame by eye.
 */
export function findPeakHold(samples: AngleSample[], holdSec = HOLD_SECONDS, rangeDeg = HOLD_RANGE_DEG): PeakHold | null {
  const v = samples.filter((s): s is { t: number; angle: number } => s.angle != null && Number.isFinite(s.angle)).sort((a, b) => a.t - b.t)
  if (!v.length) return null
  const gaps = v.slice(1).map((s, i) => s.t - v[i].t).sort((a, b) => a - b)
  const dt = gaps.length ? gaps[Math.floor(gaps.length / 2)] : SCAN_STEP_SEC
  let best: PeakHold | null = null
  for (let i = 0; i < v.length; i++) {
    let lo = v[i].angle, hi = v[i].angle, sum = 0, n = 0, j = i
    for (; j < v.length; j++) {
      if (j > i && v[j].t - v[j - 1].t > dt * 2.5) break // a gap in readings ends the hold
      lo = Math.min(lo, v[j].angle); hi = Math.max(hi, v[j].angle)
      if (hi - lo > rangeDeg) break
      sum += v[j].angle; n++
      if (v[j].t - v[i].t >= holdSec) {
        const mean = sum / n
        if (!best || mean > best.angle) best = { startT: v[i].t, endT: v[j].t, angle: mean, held: true }
        break
      }
    }
  }
  if (best) return best
  const top = v.reduce((m, s) => (s.angle > m.angle ? s : m), v[0])
  return { startT: top.t, endT: top.t, angle: top.angle, held: false }
}

// ---- rating --------------------------------------------------------------------------------------

/** Cutoffs per `${screenKey}.${movementKey}`: at or above `pass` = Pass, at or above `limited` = Limited, else Fail. Empty until agreed. */
export const ROM_CUTOFFS: Record<string, { pass: number; limited: number } | undefined> = {}

export function suggestRating(movementId: string, angleDeg: number, cutoffs = ROM_CUTOFFS): Rating | null {
  const c = cutoffs[movementId]
  if (!c || !Number.isFinite(angleDeg)) return null
  return angleDeg >= c.pass ? 'Pass' : angleDeg >= c.limited ? 'Limited' : 'Fail'
}

// ---- last test vs this one (ghost outline) -------------------------------------------------------

export const GHOST_POINTS = [LM.lShoulder, LM.rShoulder, LM.lElbow, LM.rElbow, LM.lWrist, LM.rWrist,
  LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle]
export const GHOST_BONES: [number, number][] = [
  [LM.lShoulder, LM.rShoulder], [LM.lShoulder, LM.lHip], [LM.rShoulder, LM.rHip], [LM.lHip, LM.rHip],
  [LM.lShoulder, LM.lElbow], [LM.lElbow, LM.lWrist], [LM.rShoulder, LM.rElbow], [LM.rElbow, LM.rWrist],
  [LM.lHip, LM.lKnee], [LM.lKnee, LM.lAnkle], [LM.rHip, LM.rKnee], [LM.rKnee, LM.rAnkle],
]

/** A small saved pose: just the joints that matter, as 0..1 fractions of the picture, plus its shape. */
export type SavedPose = { aspect: number; pts: Record<string, [number, number]> }

export function packPose(lms: Landmark[], width: number, height: number): SavedPose | null {
  if (!lms || lms.length < 29 || !(width > 0) || !(height > 0)) return null
  const pts: Record<string, [number, number]> = {}
  for (const i of GHOST_POINTS) {
    const p = lms[i]
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
    pts[String(i)] = [Math.round(p.x * 1e4) / 1e4, Math.round(p.y * 1e4) / 1e4]
  }
  return { aspect: width / height, pts }
}

export const isSavedPose = (x: unknown): x is SavedPose => {
  const o = x as SavedPose | null
  return !!o && typeof o.aspect === 'number' && !!o.pts && typeof o.pts === 'object'
}

const torso = (pose: SavedPose) => {
  const g = (i: number): [number, number] | null => { const p = pose.pts[String(i)]; return p ? [p[0] * pose.aspect, p[1]] : null }
  const ls = g(LM.lShoulder), rs = g(LM.rShoulder), lh = g(LM.lHip), rh = g(LM.rHip)
  if (!ls || !rs || !lh || !rh) return null
  const sm = [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2], hm = [(lh[0] + rh[0]) / 2, (lh[1] + rh[1]) / 2]
  const d = Math.hypot(sm[0] - hm[0], sm[1] - hm[1])
  return d > 0 ? d : null
}

/**
 * Where last time's joints land on today's picture: moved so the chosen joint (vertex) sits on today's,
 * and sized by the ratio of the two trunk lengths so a nearer or farther camera still lines up.
 * Returns 0..1 fractions of today's picture.
 */
export function ghostPoints(prev: SavedPose, cur: SavedPose, vertexIdx: number): Record<number, Pt> | null {
  const pv = prev.pts[String(vertexIdx)], cv = cur.pts[String(vertexIdx)]
  if (!pv || !cv) return null
  const tp = torso(prev), tc = torso(cur)
  const ratio = tp && tc ? Math.max(0.3, Math.min(3, tc / tp)) : 1
  const out: Record<number, Pt> = {}
  for (const k of Object.keys(prev.pts)) {
    const [px, py] = prev.pts[k]
    const dx = (px - pv[0]) * prev.aspect * ratio
    const dy = (py - pv[1]) * ratio
    out[Number(k)] = { x: (cv[0] * cur.aspect + dx) / cur.aspect, y: cv[1] + dy }
  }
  return out
}

/** Today minus last time, in degrees, rounded to a whole degree for display. */
export const angleChange = (now: number, before: number) => Math.round(now - before)
