'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CAPTURE_FPS_OPTIONS, FRAME_STEP_VIDEO_SEC, PLAYBACK_FPS } from '@/lib/slowMotion'
import { sprintResult, timeDifference, sprintCsv, type SprintResult } from '@/lib/sprint'
import { loadPoseModel, makeFrameMeasure, clipFrames } from '@/lib/poseRunner'
import { suggestSprint, frameTime } from '@/lib/poseSignals'

// COACH TEST VERSION of the sprint timer. Hand marking is the main way: step to the frame the athlete
// starts, mark it, step to the frame they reach the finish, mark it. "Suggest automatically" can place
// both marks using body tracking; it is only a suggestion to check by eye. Nothing is saved; results
// stay on this screen and can be copied for a spreadsheet. The video never leaves the device.

const C = {
  bg: '#0d1117', bg2: '#161b22', bg3: '#1c2333', panel: '#101826', border: '#30363d',
  gold: '#e8b84b', teal: '#39d353', red: '#f85149', blue: '#58a6ff', cyan: '#3dd9f0', orange: '#ff9f43',
  text: '#e6edf3', textMuted: '#7d8590', textDim: '#484f58', white: '#ffffff',
}

type Run = { start: number; finish: number }

export default function SprintVideoTool() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const urlRef = useRef<string | null>(null)
  const loadIdRef = useRef(0)
  const cancelRef = useRef(false)

  const [src, setSrc] = useState<string | null>(null)
  const [fileInfo, setFileInfo] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [duration, setDuration] = useState(0)
  const [vidSize, setVidSize] = useState({ w: 0, h: 0 })
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [captureFps, setCaptureFps] = useState(240)
  const [yards, setYards] = useState('20')
  const [start, setStart] = useState<number | null>(null)
  const [finish, setFinish] = useState<number | null>(null)
  const [lineX, setLineX] = useState<number | null>(null)
  const [pickingLine, setPickingLine] = useState(false)
  const [runs, setRuns] = useState<Run[]>([])
  const [reference, setReference] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const loadFile = useCallback(async (file: File) => {
    const myLoad = ++loadIdRef.current
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    setSrc(null); setLoadError(''); setDuration(0); setT(0); setPlaying(false)
    if (file.type && !file.type.startsWith('video/')) { setLoadError(`That file is a ${file.type}, not a video.`); return }
    setFileInfo(`${file.name || 'video'} · ${(file.size / 1048576).toFixed(1)} MB`)
    setPreparing(true)
    // iPhone can drop a picked clip once the picker closes; copying it into memory first keeps it.
    let source: Blob = file
    try { source = new Blob([await file.arrayBuffer()], { type: file.type || 'video/quicktime' }) } catch { /* use the file itself */ }
    setPreparing(false)
    if (myLoad !== loadIdRef.current) return
    const url = URL.createObjectURL(source)
    urlRef.current = url
    setStart(null); setFinish(null); setLineX(null); setPickingLine(false); setRuns([]); setReference({}); setMsg('')
    setSrc(`${url}#t=0.001`)
  }, [])
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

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
  const togglePlay = () => { const v = videoRef.current; if (v) { if (v.paused) v.play().catch(() => {}); else v.pause() } }
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const loop = () => { const v = videoRef.current; if (v) setT(v.currentTime); raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  // Tap on the picture to place the finish line (only while "pickingLine"). The picture is letterboxed
  // inside the player (object-fit: contain), so the tap is converted back to the picture's own width.
  const onTapVideo = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pickingLine) return
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const r = v.getBoundingClientRect()
    const scale = Math.min(r.width / v.videoWidth, r.height / v.videoHeight)
    const left = r.left + (r.width - v.videoWidth * scale) / 2
    const x = (e.clientX - left) / (v.videoWidth * scale)
    if (x < 0 || x > 1) { setMsg('Tap on the picture, not the empty space around it.'); return }
    setLineX(x); setPickingLine(false); setMsg('Finish line placed.')
  }

  const runSuggest = async () => {
    const v = videoRef.current
    if (!v || !(duration > 0)) return
    v.pause()
    cancelRef.current = false
    setBusy(true); setMsg('Starting body tracking. The first time can take a little while.')
    try {
      const { model } = await loadPoseModel()
      const res = await suggestSprint(clipFrames(duration), makeFrameMeasure(v, model), lineX, {
        onProgress: (d, n) => setMsg(`Looking at frame ${d} of ${n}…`),
        shouldCancel: () => cancelRef.current,
      })
      if (res.startFrame != null) setStart(frameTime(res.startFrame))
      if (res.finishFrame != null) setFinish(frameTime(res.finishFrame))
      if (res.startFrame != null) seek(frameTime(res.startFrame))
      const found = [res.startFrame != null ? 'start' : null, res.finishFrame != null ? 'finish' : null].filter(Boolean).join(' and ')
      setMsg(found
        ? `Suggested ${found}. Step through the video to check ${found.includes('and') ? 'each one' : 'it'}, and move it by hand if it is off.${res.note ? ' ' + res.note : ''}`
        : `${res.note ?? 'Nothing was found.'} Mark it by hand instead.`)
    } catch (e) {
      setMsg(`Automatic suggestion did not work on this device (${e instanceof Error ? e.message : String(e)}). Mark the start and finish by hand as usual.`)
    } finally {
      setBusy(false)
    }
  }

  const yardsNum = parseFloat(yards)
  const current = useMemo<SprintResult | null>(
    () => (start != null && finish != null ? sprintResult(start, finish, yardsNum, captureFps) : null),
    [start, finish, yardsNum, captureFps],
  )
  const results = useMemo(() => runs.map(r => sprintResult(r.start, r.finish, yardsNum, captureFps)), [runs, yardsNum, captureFps])

  const logRun = () => { if (start != null && finish != null && current?.ok) { setRuns(r => [...r, { start, finish }]); setMsg('Run logged.') } }
  const copyCsv = async () => {
    const rows = results.map((result, i) => {
      const n = parseFloat(reference[i] ?? '')
      return { run: i + 1, result, referenceSec: Number.isFinite(n) ? n : null }
    })
    try { await navigator.clipboard.writeText(sprintCsv(rows, { yards: yardsNum, captureFps })); setMsg('Results copied. Paste them into a spreadsheet.') }
    catch { setMsg('Could not copy. Your browser blocked it.') }
  }

  const hasVideo = !!src && duration > 0
  const ctl: React.CSSProperties = { background: C.bg3, border: `1px solid ${C.border}`, color: C.text, borderRadius: 8, minWidth: 44, height: 44, fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 10px' }
  const big = (bg: string, fg = '#0d1117'): React.CSSProperties => ({ background: bg, color: fg, border: 'none', borderRadius: 10, padding: '12px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', minHeight: 44 })
  const label: React.CSSProperties = { fontSize: 10, color: C.textMuted, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: 4 }
  const input: React.CSSProperties = { width: '100%', background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 6, padding: '10px', fontSize: 14, color: C.text, boxSizing: 'border-box' }

  return (
    <div style={{ marginBottom: 12 }}>
      <input ref={fileRef} type="file" accept="video/*" style={{ display: 'none' }}
        onChange={e => { const input = e.target; const f = input.files?.[0]; if (f) loadFile(f).finally(() => { input.value = '' }) }} />

      <div style={{ background: C.bg2, border: `1px solid ${C.gold}55`, borderRadius: 10, padding: '10px 12px', marginBottom: 12, fontSize: 12, lineHeight: 1.5, color: C.text }}>
        <b style={{ color: C.gold }}>Sprint timer, test version.</b> Step to the frame the athlete starts and the frame they reach the finish, and mark each. The video stays on this device. Compare against a stopwatch or timing gates before trusting it.
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 12 }}>
        <div style={{ padding: 12 }}>
          {src ? (
            <div onPointerDown={onTapVideo} style={{ position: 'relative', lineHeight: 0, cursor: pickingLine ? 'crosshair' : 'default' }}>
              <video ref={videoRef} src={src} playsInline muted preload="auto"
                style={{ display: 'block', maxHeight: '55vh', maxWidth: '100%', width: '100%', objectFit: 'contain', background: '#000', borderRadius: 4 }}
                onLoadedMetadata={e => {
                  const v = e.currentTarget
                  if (!v.videoWidth || !Number.isFinite(v.duration)) { setLoadError('This browser found no picture in the file. Try another clip.'); setSrc(null); return }
                  setDuration(v.duration); setVidSize({ w: v.videoWidth, h: v.videoHeight })
                }}
                onTimeUpdate={e => setT(e.currentTarget.currentTime)} onSeeked={e => setT(e.currentTarget.currentTime)}
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
                onError={e => { setLoadError(`Couldn't load this video (error ${e.currentTarget.error?.code ?? '?'}).`); setSrc(null) }} />
              {hasVideo && lineX != null && vidSize.w > 0 && (
                <svg viewBox={`0 0 ${vidSize.w} ${vidSize.h}`} preserveAspectRatio="xMidYMid meet"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
                  <line x1={lineX * vidSize.w} x2={lineX * vidSize.w} y1={0} y2={vidSize.h} stroke={C.gold} strokeWidth={Math.max(2, vidSize.w / 400)} strokeDasharray="12 8" />
                </svg>
              )}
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
              <div style={{ color: C.white, fontWeight: 700, marginBottom: 4 }}>{preparing ? 'Preparing video…' : 'Choose a sprint video'}</div>
              <div style={{ fontSize: 11, lineHeight: 1.5 }}>{preparing ? fileInfo : 'Filmed side-on from a steady spot, ideally at 240 fps, with the start and finish both in view.'}</div>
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

            <div style={{ borderTop: `1px solid ${C.border}`, padding: 12, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <button style={big(C.teal)} onClick={() => setStart(videoRef.current?.currentTime ?? t)}>Set start</button>
              <button style={big(C.orange)} onClick={() => setFinish(videoRef.current?.currentTime ?? t)}>Set finish</button>
              <button style={{ ...big(C.cyan), opacity: current?.ok ? 1 : 0.4 }} disabled={!current?.ok} onClick={logRun}>+ Log run</button>
              <span style={{ fontSize: 11, color: C.textMuted }}>Start: {start != null ? `${start.toFixed(3)} s` : '—'} · Finish: {finish != null ? `${finish.toFixed(3)} s` : '—'}</span>
            </div>

            <div style={{ borderTop: `1px solid ${C.border}`, padding: 12 }}>
              <div style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.5, marginBottom: 8 }}>
                Optional: let body tracking suggest the start and finish. Tap &quot;Place finish line&quot;, then tap the finish line on the picture. You check the result by eye.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button style={{ ...big('transparent', C.text), border: `1px solid ${pickingLine ? C.gold : C.border}` }} onClick={() => setPickingLine(p => !p)}>{pickingLine ? 'Tap the picture…' : lineX != null ? 'Move finish line' : 'Place finish line'}</button>
                <button style={big(C.gold)} disabled={busy} onClick={runSuggest}>{busy ? 'Working…' : 'Suggest automatically'}</button>
                {busy && <button style={{ ...big('transparent', C.text), border: `1px solid ${C.border}` }} onClick={() => { cancelRef.current = true }}>Stop</button>}
              </div>
              {msg && <div style={{ marginTop: 8, fontSize: 12, color: C.cyan, lineHeight: 1.5 }}>{msg}</div>}
            </div>
          </>
        )}
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={label} htmlFor="sp-fps">Filmed at (check this)</label>
            <select id="sp-fps" value={captureFps} onChange={e => setCaptureFps(parseInt(e.target.value))} style={input}>
              {CAPTURE_FPS_OPTIONS.map(o => <option key={o.fps} value={o.fps}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label style={label} htmlFor="sp-yards">Distance (yards)</label>
            <input id="sp-yards" inputMode="decimal" value={yards} onChange={e => setYards(e.target.value)} style={input} />
          </div>
        </div>
        <div style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.5, marginTop: 8 }}>
          A wrong &quot;filmed at&quot; setting changes every time by the same factor. Use the real distance between the start and finish lines.
        </div>
        {current && (
          <div style={{ marginTop: 10, fontSize: 13, color: current.ok ? C.white : C.red }}>
            {current.ok ? <><b style={{ fontSize: 22 }}>{current.timeSec.toFixed(2)} s</b> <span style={{ color: C.textMuted }}>· {current.mph.toFixed(1)} mph average · this run, not yet logged</span></> : current.reason}
          </div>
        )}
      </div>

      {results.length > 0 && (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12 }}>
          {results.map((r, i) => {
            const n = parseFloat(reference[i] ?? '')
            const diff = r.ok && Number.isFinite(n) ? timeDifference(r.timeSec, n) : null
            return (
              <div key={i} style={{ borderTop: i ? `1px solid ${C.border}` : 'none', padding: '8px 0' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Run {i + 1}</div>
                {r.ok ? <div style={{ fontSize: 12, color: C.text }}>{r.timeSec.toFixed(2)} s · {r.yardsPerSec.toFixed(2)} yd/s · {r.mph.toFixed(1)} mph average</div>
                  : <div style={{ fontSize: 12, color: C.red }}>{r.reason}</div>}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <input inputMode="decimal" placeholder="Stopwatch or gate time (s)" value={reference[i] ?? ''} onChange={e => setReference(p => ({ ...p, [i]: e.target.value }))}
                    style={{ ...input, flex: 1, padding: '8px 10px', fontSize: 13 }} aria-label={`Reference time for run ${i + 1}`} />
                  {diff != null && <span style={{ fontSize: 12, color: C.orange, whiteSpace: 'nowrap' }}>{diff >= 0 ? '+' : ''}{diff.toFixed(3)} s vs reference</span>}
                </div>
              </div>
            )
          })}
          <button style={{ ...ctl, marginTop: 10, fontSize: 12 }} onClick={copyCsv}>Copy results (for a spreadsheet)</button>
        </div>
      )}
    </div>
  )
}
