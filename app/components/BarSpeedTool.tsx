'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CAPTURE_FPS_OPTIONS, FRAME_STEP_VIDEO_SEC, PLAYBACK_FPS } from '@/lib/slowMotion'
import {
  PLATE_45LB_DIAMETER_CM, pxPerCm, repResult, summarizeSet, percentError, setToCsv,
  type Mark, type RepMark,
} from '@/lib/barSpeed'

// COACH TEST VERSION of the bar speed tool. Not shown to athletes. Nothing is saved: results stay on
// this screen, and "Copy results" gives CSV text to compare against a tape measure (see lib/barSpeed.ts
// for the method). The video never leaves the device.
//
// Taps, in order, each on a paused frame:
//   1 and 2: the top edge and the bottom edge of the plate (the ruler)
//   then, per rep: the plate centre at the lowest point, then the plate centre at the top.

const C = {
  bg: '#0d1117', bg2: '#161b22', bg3: '#1c2333', panel: '#101826', border: '#30363d',
  gold: '#e8b84b', teal: '#39d353', red: '#f85149', blue: '#58a6ff', cyan: '#3dd9f0', orange: '#ff9f43',
  text: '#e6edf3', textMuted: '#7d8590', textDim: '#484f58', white: '#ffffff',
}

type Step = 'ruler-top' | 'ruler-bottom' | 'rep-bottom' | 'rep-top'

const PROMPTS: Record<Step, { title: string; help: string }> = {
  'ruler-top': { title: 'Tap the TOP edge of the plate', help: 'Pause on any clear frame. Tap the very top of the plate you can see side-on.' },
  'ruler-bottom': { title: 'Tap the BOTTOM edge of the plate', help: 'Same frame. Tap the very bottom edge of the same plate.' },
  'rep-bottom': { title: 'Find the lowest point, tap the plate CENTER', help: 'Step to the frame just before the bar starts rising. Tap the middle of the plate.' },
  'rep-top': { title: 'Find the top (standing tall), tap the plate CENTER', help: 'Step to the frame where the lift is finished. Tap the middle of the plate.' },
}

export default function BarSpeedTool() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const urlRef = useRef<string | null>(null)
  const loadIdRef = useRef(0)

  const [src, setSrc] = useState<string | null>(null)
  const [fileInfo, setFileInfo] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [duration, setDuration] = useState(0)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [captureFps, setCaptureFps] = useState(240)
  const [plateCm, setPlateCm] = useState(String(PLATE_45LB_DIAMETER_CM))

  const [step, setStep] = useState<Step>('ruler-top')
  const [rulerTop, setRulerTop] = useState<Mark | null>(null)
  const [rulerBottom, setRulerBottom] = useState<Mark | null>(null)
  const [pendingBottom, setPendingBottom] = useState<Mark | null>(null)
  const [reps, setReps] = useState<RepMark[]>([])
  const [tape, setTape] = useState<Record<number, string>>({})
  const [msg, setMsg] = useState('')

  // ---- loading ---------------------------------------------------------------------------
  const loadFile = useCallback(async (file: File) => {
    const myLoad = ++loadIdRef.current
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    setSrc(null); setLoadError(''); setDuration(0); setT(0); setPlaying(false)
    if (file.type && !file.type.startsWith('video/')) {
      setLoadError(`That file is a ${file.type}, not a video.`)
      return
    }
    setFileInfo(`${file.name || 'video'} · ${(file.size / 1048576).toFixed(1)} MB`)
    setPreparing(true)
    // iPhone can drop a picked clip once the picker closes; copying it into memory first keeps it.
    let source: Blob = file
    try { source = new Blob([await file.arrayBuffer()], { type: file.type || 'video/quicktime' }) } catch { /* use the file itself */ }
    setPreparing(false)
    if (myLoad !== loadIdRef.current) return
    const url = URL.createObjectURL(source)
    urlRef.current = url
    setRulerTop(null); setRulerBottom(null); setPendingBottom(null); setReps([]); setTape({}); setStep('ruler-top'); setMsg('')
    setSrc(`${url}#t=0.001`)
  }, [])

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  // ---- video controls --------------------------------------------------------------------
  const seek = useCallback((time: number) => {
    const v = videoRef.current
    if (!v) return
    const c = Math.max(0, Math.min(v.duration || 0, time))
    v.currentTime = c
    setT(c)
  }, [])
  const stepFrames = useCallback((n: number) => {
    const v = videoRef.current
    if (!v) return
    v.pause()
    const frame = Math.floor(v.currentTime * PLAYBACK_FPS + 1e-6) + n
    seek((frame + 0.5) / PLAYBACK_FPS)
  }, [seek])
  const togglePlay = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const loop = () => { const v = videoRef.current; if (v) setT(v.currentTime); raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  // ---- taps ------------------------------------------------------------------------------
  // Convert a tap on the video element to a pixel row in the video frame, allowing for the empty
  // bands "object-fit: contain" can leave around the picture.
  const rowFromTap = (clientY: number): number | null => {
    const v = videoRef.current
    if (!v || !v.videoWidth || !v.videoHeight) return null
    const r = v.getBoundingClientRect()
    const scale = Math.min(r.width / v.videoWidth, r.height / v.videoHeight)
    const shownH = v.videoHeight * scale
    const top = r.top + (r.height - shownH) / 2
    const y = (clientY - top) / scale
    return y < 0 || y > v.videoHeight ? null : y
  }

  const onTap = (e: React.PointerEvent<HTMLDivElement>) => {
    const v = videoRef.current
    if (!v || !duration) return
    v.pause()
    const y = rowFromTap(e.clientY)
    if (y == null) { setMsg('Tap on the picture, not the empty space around it.'); return }
    const mark: Mark = { t: v.currentTime, y }
    setMsg('')
    if (step === 'ruler-top') { setRulerTop(mark); setStep('ruler-bottom') }
    else if (step === 'ruler-bottom') { setRulerBottom(mark); setStep('rep-bottom') }
    else if (step === 'rep-bottom') { setPendingBottom(mark); setStep('rep-top') }
    else if (pendingBottom) {
      setReps(rs => [...rs, { bottom: pendingBottom, top: mark }])
      setPendingBottom(null); setStep('rep-bottom')
    }
  }

  const undo = () => {
    setMsg('')
    if (step === 'rep-top') { setPendingBottom(null); setStep('rep-bottom'); return }
    if (step === 'rep-bottom' && reps.length) { setReps(rs => rs.slice(0, -1)); return }
    if (step === 'rep-bottom') { setRulerBottom(null); setStep('ruler-bottom'); return }
    if (step === 'ruler-bottom') { setRulerTop(null); setStep('ruler-top') }
  }
  const redoRuler = () => { setRulerTop(null); setRulerBottom(null); setPendingBottom(null); setReps([]); setTape({}); setStep('ruler-top'); setMsg('') }

  // ---- results ---------------------------------------------------------------------------
  const plateNum = parseFloat(plateCm)
  const scale = useMemo(
    () => (rulerTop && rulerBottom ? pxPerCm(rulerTop.y, rulerBottom.y, plateNum) : null),
    [rulerTop, rulerBottom, plateNum],
  )
  const results = useMemo(
    () => (scale ? reps.map(r => repResult(r, scale, captureFps)) : []),
    [reps, scale, captureFps],
  )
  const summary = useMemo(() => summarizeSet(results), [results])

  const copyCsv = async () => {
    const rows = results.map((result, i) => {
      const n = parseFloat(tape[i] ?? '')
      return { rep: i + 1, result, tapeCm: Number.isFinite(n) ? n : null }
    })
    try {
      await navigator.clipboard.writeText(setToCsv(rows, { captureFps, plateDiameterCm: plateNum }))
      setMsg('Results copied. Paste them into a spreadsheet.')
    } catch { setMsg('Could not copy. Your browser blocked it.') }
  }

  const hasVideo = !!src && duration > 0
  const ctl: React.CSSProperties = { background: C.bg3, border: `1px solid ${C.border}`, color: C.text, borderRadius: 8, minWidth: 44, height: 44, fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 10px' }
  const prompt = PROMPTS[step]
  const label: React.CSSProperties = { fontSize: 10, color: C.textMuted, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: 4 }
  const input: React.CSSProperties = { width: '100%', background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 6, padding: '10px', fontSize: 14, color: C.text, boxSizing: 'border-box' }

  return (
    <div style={{ marginBottom: 12 }}>
      <input ref={fileRef} type="file" accept="video/*" style={{ display: 'none' }}
        onChange={e => { const input = e.target; const f = input.files?.[0]; if (f) loadFile(f).finally(() => { input.value = '' }) }} />

      <div style={{ background: C.bg2, border: `1px solid ${C.gold}55`, borderRadius: 10, padding: '10px 12px', marginBottom: 12, fontSize: 12, lineHeight: 1.5, color: C.text }}>
        <b style={{ color: C.gold }}>Bar speed, test version.</b> For checking accuracy before athletes use it. Front squat, filmed side-on, with a 45 lb plate on the near side of the bar. The video stays on this device. Testing automatic body tracking on an iPhone? <a href="/cv-test" style={{ color: C.blue }}>Open the iPhone video test</a>.
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 12 }}>
        <div style={{ padding: 12 }}>
          {src ? (
            <div onPointerDown={onTap} style={{ position: 'relative', lineHeight: 0, touchAction: 'pan-y', cursor: hasVideo ? 'crosshair' : 'default' }}>
              <video ref={videoRef} src={src} playsInline muted preload="auto"
                style={{ display: 'block', maxHeight: '55vh', maxWidth: '100%', width: '100%', objectFit: 'contain', background: '#000', borderRadius: 4 }}
                onLoadedMetadata={e => {
                  const v = e.currentTarget
                  if (!v.videoWidth || !Number.isFinite(v.duration)) { setLoadError('This browser found no picture in the file. Try another clip.'); setSrc(null); return }
                  setDuration(v.duration)
                }}
                onTimeUpdate={e => setT(e.currentTarget.currentTime)} onSeeked={e => setT(e.currentTarget.currentTime)}
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
                onError={e => { setLoadError(`Couldn't load this video (error ${e.currentTarget.error?.code ?? '?'}).`); setSrc(null) }} />
              {!hasVideo && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.white, fontSize: 12 }}>Loading video…</div>}
              {hasVideo && (
                <div style={{ position: 'absolute', top: 8, left: 8, background: 'rgba(13,17,23,0.82)', color: C.white, borderRadius: 14, padding: '5px 9px', fontSize: 11, fontWeight: 600, lineHeight: 1 }}>
                  {t.toFixed(3)} s · Frame {Math.floor(t * PLAYBACK_FPS + 1e-6)}
                </div>
              )}
            </div>
          ) : (
            <button onClick={() => fileRef.current?.click()}
              style={{ width: '100%', border: `2px dashed ${C.border}`, background: 'transparent', color: C.textMuted, borderRadius: 14, padding: '36px 16px', cursor: 'pointer', fontSize: 13 }}>
              <div style={{ fontSize: 28, marginBottom: 8 }}>🎥</div>
              <div style={{ color: C.white, fontWeight: 700, marginBottom: 4 }}>{preparing ? 'Preparing video…' : 'Choose a front squat video'}</div>
              <div style={{ fontSize: 11, lineHeight: 1.5 }}>{preparing ? fileInfo : 'Filmed side-on at 240 fps, with the near plate fully in view.'}</div>
            </button>
          )}
          {loadError && <div style={{ marginTop: 10, color: C.red, fontSize: 12, padding: '8px 10px', background: 'rgba(248,81,73,0.1)', borderRadius: 8 }}>{loadError}</div>}
        </div>

        {hasVideo && (
          <>
            <div style={{ borderTop: `1px solid ${C.border}`, padding: 12 }}>
              <input type="range" min={0} max={duration} step={FRAME_STEP_VIDEO_SEC / 4} value={t}
                onChange={e => { videoRef.current?.pause(); seek(parseFloat(e.target.value)) }}
                style={{ width: '100%', accentColor: C.cyan }} aria-label="Scrub the video" />
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <button style={{ ...ctl, background: C.text, color: C.bg }} onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
                <button style={ctl} onClick={() => stepFrames(-10)} aria-label="Back 10 frames">«</button>
                <button style={ctl} onClick={() => stepFrames(-1)} aria-label="Back 1 frame">‹</button>
                <button style={ctl} onClick={() => stepFrames(1)} aria-label="Forward 1 frame">›</button>
                <button style={ctl} onClick={() => stepFrames(10)} aria-label="Forward 10 frames">»</button>
              </div>
            </div>

            <div style={{ borderTop: `1px solid ${C.border}`, padding: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.gold, marginBottom: 4 }}>{prompt.title}</div>
              <div style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.5, marginBottom: 8 }}>{prompt.help}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button style={{ ...ctl, fontSize: 12 }} onClick={undo}>Undo last tap</button>
                <button style={{ ...ctl, fontSize: 12 }} onClick={redoRuler}>Start over (new ruler)</button>
                <button style={{ ...ctl, fontSize: 12 }} onClick={() => fileRef.current?.click()}>Different video</button>
              </div>
              {msg && <div style={{ marginTop: 8, fontSize: 12, color: C.cyan }}>{msg}</div>}
            </div>
          </>
        )}
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={label} htmlFor="bs-fps">Filmed at (check this)</label>
            <select id="bs-fps" value={captureFps} onChange={e => setCaptureFps(parseInt(e.target.value))} style={input}>
              {CAPTURE_FPS_OPTIONS.map(o => <option key={o.fps} value={o.fps}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label style={label} htmlFor="bs-plate">Plate size (cm)</label>
            <input id="bs-plate" inputMode="decimal" value={plateCm} onChange={e => setPlateCm(e.target.value)} style={input} />
          </div>
        </div>
        <div style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.5, marginTop: 8 }}>
          A wrong &quot;filmed at&quot; setting changes every speed by the same factor. A 45 lb plate is about 45 cm (17.7 in) across; measure yours and change it here if it differs.
        </div>
      </div>

      {scale && (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12 }}>
          <div style={{ fontSize: 11, color: C.textMuted, marginBottom: 8 }}>Ruler: {scale.toFixed(2)} pixels per cm</div>
          {results.length === 0 && <div style={{ fontSize: 13, color: C.textMuted }}>Now mark the first rep.</div>}

          {summary && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 22, fontWeight: 800, color: C.white }}>{summary.avgOfReps.toFixed(2)} <span style={{ fontSize: 12, color: C.textMuted, fontWeight: 400 }}>m/s average of {summary.reps} rep{summary.reps !== 1 ? 's' : ''}</span></div>
              <div style={{ fontSize: 12, color: C.textMuted }}>Fastest: rep {summary.bestRep}, {summary.best.toFixed(2)} m/s. Average speed on the way up, bottom to top.</div>
            </div>
          )}

          {results.map((r, i) => {
            const n = parseFloat(tape[i] ?? '')
            const err = r.ok && Number.isFinite(n) ? percentError(r.distanceCm, n) : null
            return (
              <div key={i} style={{ borderTop: `1px solid ${C.border}`, padding: '8px 0' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Rep {i + 1}</div>
                {r.ok ? (
                  <div style={{ fontSize: 12, color: C.text, lineHeight: 1.6 }}>
                    {r.avgSpeedMS.toFixed(2)} m/s · rose {r.distanceCm.toFixed(1)} cm · {r.timeSec.toFixed(2)} s
                  </div>
                ) : <div style={{ fontSize: 12, color: C.red }}>{r.reason}</div>}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <input inputMode="decimal" placeholder="Tape-measured rise (cm)" value={tape[i] ?? ''} onChange={e => setTape(p => ({ ...p, [i]: e.target.value }))}
                    style={{ ...input, flex: 1, padding: '8px 10px', fontSize: 13 }} aria-label={`Tape-measured rise for rep ${i + 1}`} />
                  {err != null && <span style={{ fontSize: 12, color: C.orange, whiteSpace: 'nowrap' }}>{err >= 0 ? '+' : ''}{err.toFixed(1)}% vs tape</span>}
                </div>
              </div>
            )
          })}

          {results.length > 0 && (
            <button style={{ ...ctl, marginTop: 10, fontSize: 12 }} onClick={copyCsv}>Copy results (for a spreadsheet)</button>
          )}
        </div>
      )}
    </div>
  )
}
