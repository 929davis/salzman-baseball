'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import {
  summarizeTimings, clipFrameCount, estimateFullClipSeconds, formatReport,
  type DiagnosticResult,
} from '@/lib/cvDiagnostics'

// Test page for any signed-in user (coach or athlete): does a pose model run on this iPhone, and how
// fast? It answers one question before any athlete-facing computer vision gets built. Open it in Safari
// on the phone you care about, then send the copied report to the coach.
//
// What it does: downloads the MediaPipe pose model (library + model file, a few MB, from jsDelivr and
// Google's model storage), runs it on a few frames of a video you pick, and reports timings and any
// errors. The video itself never leaves the phone and nothing is saved to the database.

const LIB_VERSION = '0.10.14'
const LIB_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${LIB_VERSION}/vision_bundle.mjs`
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${LIB_VERSION}/wasm`
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
const RUN_MARK = 'cvtest-run-in-progress'
const PLAYBACK_FPS = 30

type Landmarker = {
  detectForVideo: (v: HTMLVideoElement, ts: number) => { landmarks: { x: number; y: number }[][] }
  close: () => void
}
type VisionModule = {
  FilesetResolver: { forVisionTasks: (u: string) => Promise<unknown> }
  PoseLandmarker: { createFromOptions: (fileset: unknown, opts: unknown) => Promise<Landmarker> }
}

const C = {
  bg: '#0d1117', bg2: '#161b22', bg3: '#1c2333', border: '#30363d',
  gold: '#e8b84b', teal: '#39d353', red: '#f85149', blue: '#58a6ff',
  text: '#e6edf3', textMuted: '#7d8590', textDim: '#484f58', white: '#ffffff',
}

const msg = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))

function seekTo(v: HTMLVideoElement, t: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const start = performance.now()
    const on = () => { clearTimeout(timer); v.removeEventListener('seeked', on); resolve(performance.now() - start) }
    const timer = setTimeout(() => { v.removeEventListener('seeked', on); reject(new Error(`Jumping to ${t.toFixed(2)} s timed out`)) }, 6000)
    v.addEventListener('seeked', on)
    v.currentTime = t
  })
}

export default function CvTestPage() {
  const router = useRouter()
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const landmarkerRef = useRef<Landmarker | null>(null)
  const urlRef = useRef<string | null>(null)

  const [allowed, setAllowed] = useState(false)
  const [libMs, setLibMs] = useState<number | null>(null)
  const [modelMs, setModelMs] = useState<number | null>(null)
  const [delegate, setDelegate] = useState<'GPU' | 'CPU' | null>(null)
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [clipInfo, setClipInfo] = useState<DiagnosticResult['clip']>(null)
  const [clipSrc, setClipSrc] = useState<string | null>(null)
  const [frames, setFrames] = useState(40)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
  const [runError, setRunError] = useState<string | null>(null)
  const [result, setResult] = useState<{ sampled: number; found: number; seek: number[]; inf: number[] } | null>(null)
  // A marker is set while a test runs and removed when it finishes. If it is still there when the page
  // opens, the last test never finished: on an iPhone that usually means Safari ran out of memory and
  // reloaded the page. (The page shows nothing until the coach check passes, so this read is safe.)
  const [unfinished] = useState(() => {
    try { return typeof sessionStorage !== 'undefined' && !!sessionStorage.getItem(RUN_MARK) } catch { return false }
  })
  const [copied, setCopied] = useState('')
  const [isCoach, setIsCoach] = useState(false)
  const [who, setWho] = useState('')

  // Signed-in users only (coach or athlete); everyone else goes to the login page.
  useEffect(() => {
    const supabase = createClient()
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/auth/login'); return }
      // Any signed-in user can run the test (athletes send their report to the coach). It reads nothing
      // from the database and saves nothing; the sign-in only keeps it from being a public page.
      const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
      setIsCoach(profile?.role === 'coach')
      setAllowed(true)
    })()
  }, [router])


  useEffect(() => () => {
    landmarkerRef.current?.close()
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
  }, [])

  const loadModel = useCallback(async () => {
    setLoading(true); setReady(false); setLoadError(null); setLibMs(null); setModelMs(null); setDelegate(null)
    landmarkerRef.current?.close(); landmarkerRef.current = null
    try {
      const t0 = performance.now()
      // Imported at run time from the CDN so it never becomes part of the app's own code.
      const importer = new Function('u', 'return import(u)') as (u: string) => Promise<VisionModule>
      const mod = await importer(LIB_URL)
      const fileset = await mod.FilesetResolver.forVisionTasks(WASM_URL)
      const t1 = performance.now()
      setLibMs(t1 - t0)
      const make = (d: 'GPU' | 'CPU') => mod.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: d },
        runningMode: 'VIDEO', numPoses: 1,
      })
      let used: 'GPU' | 'CPU' = 'GPU'
      let lm: Landmarker
      try { lm = await make('GPU') } catch { used = 'CPU'; lm = await make('CPU') }
      landmarkerRef.current = lm
      setDelegate(used)
      setModelMs(performance.now() - t1)
      setReady(true)
    } catch (e) {
      setLoadError(msg(e))
    } finally {
      setLoading(false)
    }
  }, [])

  const chooseClip = (file: File) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    const url = URL.createObjectURL(file)
    urlRef.current = url
    setResult(null); setRunError(null); setProgress('')
    setClipInfo({ name: file.name || 'video', sizeMb: file.size / 1048576, width: 0, height: 0, durationSec: 0 })
    setClipSrc(`${url}#t=0.001`)
  }

  const runTest = async () => {
    const v = videoRef.current
    const lm = landmarkerRef.current
    if (!v || !lm || !clipInfo || !clipInfo.durationSec) return
    setRunning(true); setRunError(null); setResult(null)
    try { sessionStorage.setItem(RUN_MARK, '1') } catch { /* private mode */ }
    const seek: number[] = [], inf: number[] = []
    let found = 0
    try {
      v.pause()
      const total = clipFrameCount(clipInfo.durationSec, PLAYBACK_FPS)
      const n = Math.max(1, Math.min(frames, total - 2))
      // Consecutive frames from 40% into the clip: that is how a real analysis would feed the model.
      const first = Math.max(0, Math.min(total - n - 1, Math.floor(total * 0.4)))
      for (let i = 0; i < n; i++) {
        setProgress(`Frame ${i + 1} of ${n}`)
        seek.push(await seekTo(v, (first + i + 0.5) / PLAYBACK_FPS))
        const t0 = performance.now()
        const out = lm.detectForVideo(v, Math.round(performance.now()) + i)
        inf.push(performance.now() - t0)
        if (out.landmarks && out.landmarks.length > 0) found++
        await new Promise(r => setTimeout(r, 0)) // let the screen update
      }
      setResult({ sampled: n, found, seek, inf })
      setProgress('Done')
    } catch (e) {
      setRunError(msg(e))
      setProgress('Stopped')
    } finally {
      try { sessionStorage.removeItem(RUN_MARK) } catch { /* private mode */ }
      setRunning(false)
    }
  }

  const infStats = result ? summarizeTimings(result.inf) : null
  const total = clipInfo ? clipFrameCount(clipInfo.durationSec, PLAYBACK_FPS) : 0
  // Only built once a test has produced a result (that is always in the browser), never while the page is
  // being prepared on the server where there is no window.
  const report: DiagnosticResult | null = !result || typeof window === 'undefined' ? null : {
    userAgent: navigator.userAgent,
    screen: `${window.screen.width}x${window.screen.height} @${window.devicePixelRatio}x`,
    cores: navigator.hardwareConcurrency ?? null,
    memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
    libraryLoadMs: libMs, modelLoadMs: modelMs, delegate, loadError,
    clip: clipInfo && clipInfo.durationSec ? clipInfo : null,
    sampled: result?.sampled ?? 0,
    poseFoundPct: result ? (result.found / result.sampled) * 100 : null,
    seek: result ? summarizeTimings(result.seek) : null,
    inference: infStats,
    fullClipFrames: total,
    fullClipEstimateSec: infStats ? estimateFullClipSeconds(total, infStats.avg) : null,
    runError, previousRunUnfinished: unfinished, who: who.trim() || undefined,
  }
  const reportText = report ? formatReport(report) : ''

  const copyReport = async () => {
    try { await navigator.clipboard.writeText(reportText); setCopied('Copied. Paste it into your message.') }
    catch { setCopied('Copy was blocked. Press and hold the text below to copy it.') }
  }

  if (!allowed) return <div style={{ background: C.bg, minHeight: '100vh', color: C.textMuted, padding: 24, fontFamily: 'system-ui' }}>Loading…</div>

  const btn = (primary: boolean, disabled: boolean): React.CSSProperties => ({
    width: '100%', padding: '14px 16px', borderRadius: 10, fontSize: 15, fontWeight: 700, border: primary ? 'none' : `1px solid ${C.border}`,
    background: disabled ? C.bg3 : primary ? C.gold : 'transparent', color: disabled ? C.textDim : primary ? '#0d1117' : C.text, cursor: disabled ? 'default' : 'pointer',
  })
  const card: React.CSSProperties = { background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16, marginBottom: 14 }
  const h: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: C.gold, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }
  const p: React.CSSProperties = { fontSize: 13, color: C.textMuted, lineHeight: 1.5, margin: '0 0 10px' }
  const modelReady = ready && !loading && !loadError

  return (
    <div style={{ fontFamily: 'system-ui,-apple-system,sans-serif', background: C.bg, minHeight: '100vh', color: C.text, maxWidth: 520, margin: '0 auto', padding: '16px 16px 48px' }}>
      <button onClick={() => router.push(isCoach ? '/coach' : '/pitcher')} style={{ background: 'transparent', border: 'none', color: C.textMuted, fontSize: 13, cursor: 'pointer', padding: 0, marginBottom: 10 }}>← Back to {isCoach ? 'Coach Dashboard' : 'your dashboard'}</button>
      <h1 style={{ fontSize: 20, margin: '0 0 6px', color: C.white }}>iPhone video test</h1>
      <p style={p}>Checks whether the phone can run body tracking on a video, and how fast. Open this in Safari on the iPhone you want to test. Your video stays on the phone. Nothing is saved. When it finishes, tap &quot;Copy report&quot; and text it to Coach.</p>
      <label style={{ fontSize: 12, color: C.textMuted, display: 'block', marginBottom: 6 }} htmlFor="who">Your name (so Coach knows whose phone this is)</label>
      <input id="who" value={who} onChange={e => setWho(e.target.value)} placeholder="e.g. Jake"
        style={{ width: '100%', padding: 12, fontSize: 15, background: C.bg3, color: C.text, border: `1px solid ${C.border}`, borderRadius: 8, marginBottom: 14, boxSizing: 'border-box' }} />

      {unfinished && (
        <div style={{ ...card, borderColor: C.red, color: C.red, fontSize: 13 }}>
          The last test in this tab never finished. The page reloaded or crashed, which on an iPhone usually means it ran out of memory. Try a shorter clip or fewer frames.
        </div>
      )}

      <div style={card}>
        <div style={h}>Step 1: Start the body-tracking model</div>
        <p style={p}>Downloads a few MB from jsDelivr and Google, then starts it on this phone.</p>
        <button style={btn(true, loading)} disabled={loading} onClick={loadModel}>{loading ? 'Starting…' : modelReady ? 'Start again' : 'Start model'}</button>
        {modelReady && <div style={{ fontSize: 13, color: C.teal, marginTop: 10 }}>Ready. Library {libMs != null ? (libMs / 1000).toFixed(1) : '?'} s, model {modelMs != null ? (modelMs / 1000).toFixed(1) : '?'} s, running on {delegate}.</div>}
        {loadError && <div style={{ fontSize: 13, color: C.red, marginTop: 10, wordBreak: 'break-word' }}>Could not start: {loadError}</div>}
      </div>

      <div style={card}>
        <div style={h}>Step 2: Choose a clip</div>
        <p style={p}>Use a real one: a 240 fps jump, squat or sprint clip is the best test.</p>
        <input ref={fileRef} type="file" accept="video/*" style={{ display: 'none' }}
          onChange={e => { const input = e.target; const f = input.files?.[0]; if (f) chooseClip(f); input.value = '' }} />
        <button style={btn(false, false)} onClick={() => fileRef.current?.click()}>{clipInfo ? 'Choose a different clip' : 'Choose a video'}</button>
        {clipSrc && (
          <video ref={videoRef} src={clipSrc} playsInline muted preload="auto"
            style={{ display: 'block', width: '100%', maxHeight: 220, objectFit: 'contain', background: '#000', borderRadius: 8, marginTop: 12 }}
            onLoadedMetadata={e => {
              const v = e.currentTarget
              setClipInfo(ci => ci ? { ...ci, width: v.videoWidth, height: v.videoHeight, durationSec: v.duration } : ci)
            }}
            onError={e => setRunError(`This phone could not open the clip (error ${e.currentTarget.error?.code ?? '?'}).`)} />
        )}
        {clipInfo && clipInfo.durationSec > 0 && (
          <div style={{ fontSize: 12, color: C.textMuted, marginTop: 8 }}>{clipInfo.name}: {clipInfo.sizeMb.toFixed(1)} MB, {clipInfo.width}×{clipInfo.height}, {clipInfo.durationSec.toFixed(1)} s</div>
        )}
      </div>

      <div style={card}>
        <div style={h}>Step 3: Run the test</div>
        <p style={p}>Runs body tracking on a run of frames from the middle of the clip and times each one.</p>
        <label style={{ fontSize: 12, color: C.textMuted, display: 'block', marginBottom: 6 }} htmlFor="frames">How many frames</label>
        <select id="frames" value={frames} onChange={e => setFrames(parseInt(e.target.value))}
          style={{ width: '100%', padding: 12, fontSize: 15, background: C.bg3, color: C.text, border: `1px solid ${C.border}`, borderRadius: 8, marginBottom: 12 }}>
          <option value={20}>20 (quick)</option>
          <option value={40}>40</option>
          <option value={80}>80 (long)</option>
        </select>
        <button style={btn(true, !modelReady || !clipInfo?.durationSec || running)} disabled={!modelReady || !clipInfo?.durationSec || running} onClick={runTest}>
          {running ? 'Running…' : 'Run test'}
        </button>
        {progress && <div style={{ fontSize: 13, color: C.textMuted, marginTop: 10 }}>{progress}</div>}
        {runError && <div style={{ fontSize: 13, color: C.red, marginTop: 10, wordBreak: 'break-word' }}>{runError}</div>}
      </div>

      {result && infStats && report && (
        <div style={card}>
          <div style={h}>Result</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.white }}>{infStats.avg.toFixed(0)} ms <span style={{ fontSize: 13, color: C.textMuted, fontWeight: 400 }}>per frame, average</span></div>
          <p style={p}>
            Body found in {report.poseFoundPct?.toFixed(0)}% of {result.sampled} frames. Slowest frame {infStats.max.toFixed(0)} ms.
            {report.fullClipEstimateSec != null && <> Every frame of this clip ({total} frames) would take about {report.fullClipEstimateSec.toFixed(0)} seconds.</>}
          </p>
          <button style={btn(true, false)} onClick={copyReport}>Copy report</button>
          {copied && <div style={{ fontSize: 12, color: C.teal, marginTop: 8 }}>{copied}</div>}
          <textarea readOnly value={reportText} style={{ width: '100%', minHeight: 220, marginTop: 10, background: C.bg3, color: C.text, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10, fontSize: 12, fontFamily: 'ui-monospace,monospace', boxSizing: 'border-box' }} />
        </div>
      )}
    </div>
  )
}
