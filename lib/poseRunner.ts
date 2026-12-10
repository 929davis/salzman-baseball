// Browser-only helpers that connect the pose model (MediaPipe) to a <video> and to the pure frame
// logic in lib/poseSignals.ts. The video stays on the device. The library and model files are
// downloaded from jsDelivr and Google's model storage; no video or athlete data is sent anywhere.
//
// NOT YET TESTED ON A REAL iPhone: the coach-only page /cv-test measures that. Every tool that uses
// this keeps hand marking as the way to finish the job, and shows plain errors when this fails.
import { PLAYBACK_FPS, sampleFromLandmarks, type FrameSample, type Landmark, type Measure } from './poseSignals'

const LIB_VERSION = '0.10.14'
const LIB_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${LIB_VERSION}/vision_bundle.mjs`
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${LIB_VERSION}/wasm`
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

export type PoseModel = {
  detect: (v: HTMLVideoElement) => { landmarks: Landmark[][] }
  close: () => void
}
type VisionModule = {
  FilesetResolver: { forVisionTasks: (u: string) => Promise<unknown> }
  PoseLandmarker: { createFromOptions: (fileset: unknown, opts: unknown) => Promise<PoseModel> }
}

let cached: Promise<{ model: PoseModel; delegate: 'GPU' | 'CPU' }> | null = null

/** Starts the pose model once and reuses it. Frames are read one at a time (image mode), so jumping around the video is fine. */
export function loadPoseModel(): Promise<{ model: PoseModel; delegate: 'GPU' | 'CPU' }> {
  if (!cached) {
    cached = (async () => {
      // Imported at run time from the CDN so it never becomes part of the app's own code.
      const importer = new Function('u', 'return import(u)') as (u: string) => Promise<VisionModule>
      const mod = await importer(LIB_URL)
      const fileset = await mod.FilesetResolver.forVisionTasks(WASM_URL)
      const make = (d: 'GPU' | 'CPU') => mod.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: d },
        runningMode: 'IMAGE', numPoses: 1,
      })
      try { return { model: await make('GPU'), delegate: 'GPU' as const } }
      catch { return { model: await make('CPU'), delegate: 'CPU' as const } }
    })()
    cached.catch(() => { cached = null }) // let a failed start be tried again
  }
  return cached
}

function waitSeeked(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const on = () => { clearTimeout(timer); v.removeEventListener('seeked', on); resolve() }
    const timer = setTimeout(() => { v.removeEventListener('seeked', on); reject(new Error(`The video would not jump to ${t.toFixed(2)} s`)) }, 6000)
    v.addEventListener('seeked', on)
    v.currentTime = t
  })
}

/** Reads one frame of the video: jump to it, give Safari a moment to paint it, run the model on it. */
export function makeFrameMeasure(video: HTMLVideoElement, model: PoseModel): Measure {
  return async (frame: number): Promise<FrameSample | null> => {
    const t = (frame + 0.5) / PLAYBACK_FPS
    if (Math.abs(video.currentTime - t) > 1e-4) await waitSeeked(video, t)
    await new Promise<void>(r => requestAnimationFrame(() => r()))
    const out = model.detect(video)
    return sampleFromLandmarks(frame, out.landmarks?.[0])
  }
}

/** All 33 body points on the frame at `videoSec` (null when no body is found). Used by the mobility tool. */
export async function readLandmarksAt(video: HTMLVideoElement, model: PoseModel, videoSec: number): Promise<Landmark[] | null> {
  if (Math.abs(video.currentTime - videoSec) > 1e-4) await waitSeeked(video, videoSec)
  await new Promise<void>(r => requestAnimationFrame(() => r()))
  const out = model.detect(video)
  return out.landmarks?.[0] ?? null
}

export const clipFrames =(durationVideoSec: number) =>
  Number.isFinite(durationVideoSec) && durationVideoSec > 0 ? Math.floor(durationVideoSec * PLAYBACK_FPS) : 0
