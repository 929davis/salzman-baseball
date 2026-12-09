'use client'
import { useState, useRef, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { angleAt } from '@/lib/angles'
import { CAPTURE_FPS_OPTIONS, FRAME_STEP_VIDEO_SEC, realToVideoSec, videoToRealSec } from '@/lib/slowMotion'
import DeliveryTimeline, { type DeliveryEventDef } from '@/app/components/DeliveryTimeline'

const C = {
  bg:'#0d1117',bg2:'#161b22',bg3:'#1c2333',border:'#30363d',
  gold:'#e8b84b',goldDim:'#a07c28',goldBg:'rgba(232,184,75,0.08)',
  teal:'#39d353',red:'#f85149',blue:'#58a6ff',purple:'#a371f7',
  text:'#e6edf3',textMuted:'#7d8590',textDim:'#484f58',white:'#ffffff',
}

// Reused from the live principles doc rather than invented — see
// "Stride length: 90-100% of body height" and "Hip/shoulder separation: 40-60 degrees".
const STRIDE_TARGET_PCT_HT:[number,number] = [90,100]
const HIP_SHOULDER_SEP_TARGET_DEG:[number,number] = [40,60]

const KEY_EVENTS = [
  'Front Foot Off Ground',
  'Peak Leg Lift',
  'Hand Break',
  'Bottom of Back Leg Loading',
  'Foot Plant (Weight-Bearing)',
  'Hip Rotation Stop',
  'Max External Rotation (MER)',
  'Release',
]

// Events that can happen in either order depending on the pitcher (some break their hands before peak
// leg lift; the bottom of the back-leg load can come before or after the hand break). Within this group
// the order is whatever the marked times say; it is never treated as a mistake.
const LEG_LOAD_EVENT = 'Bottom of Back Leg Loading'
const INTERCHANGEABLE_EVENTS:string[][] = [['Peak Leg Lift','Hand Break',LEG_LOAD_EVENT]]

// Timeline presentation for each key event: short pin label + colour. Order must match KEY_EVENTS.
const EVENT_DEFS:DeliveryEventDef[] = [
  {name:'Front Foot Off Ground',short:'Foot off',color:'#58a6ff'},
  {name:'Peak Leg Lift',short:'Peak lift',color:'#39d3c3'},
  {name:'Hand Break',short:'Hand break',color:'#39d353'},
  {name:LEG_LOAD_EVENT,short:'Leg load',color:'#f778ba'},
  {name:'Foot Plant (Weight-Bearing)',short:'Foot plant',color:'#e8b84b'},
  {name:'Hip Rotation Stop',short:'Hips stop',color:'#f0883e'},
  {name:'Max External Rotation (MER)',short:'MER',color:'#f85149'},
  {name:'Release',short:'Release',color:'#a371f7'},
]

type PhaseDuration = { fromEvent:string, toEvent:string, durationSec:number }
type PhaseDurationResult = { consecutive:PhaseDuration[], footPlantToRelease:number|null, merToRelease:number|null }

// Finds each canonical KEY_EVENT's timestamp within ONE session (matched by session_label,
// since mechanics_frame_logs has no session_id/foreign key -- free-text label matching is a
// real limitation, documented rather than hidden). If an event was logged more than once in
// the same session, the most recently saved tag wins (entries arrive already sorted
// newest-first). Returns both the full consecutive-phase chain AND the two specific
// non-adjacent comparisons (foot plant->release, MER->release) that have a published
// research association to show alongside them.
function latestEventEntries(entries:LogEntry[], sessionLabel:string):Map<string,LogEntry>{
  const scoped = sessionLabel ? entries.filter(e=>e.sessionLabel===sessionLabel) : []
  const byEvent = new Map<string,LogEntry>()
  for (const e of scoped){ if (e.keyEvent && KEY_EVENTS.includes(e.keyEvent) && !byEvent.has(e.keyEvent)) byEvent.set(e.keyEvent,e) }
  return byEvent
}

// Durations are REAL seconds. Marks are stored as raw video time (so every saved record stays valid
// and the timeline can still seek the video), and are converted here with the same slow-motion rule
// the jump tools use. Without this, a 240 fps clip's delivery read 8x too long.
function computePhaseDurations(entries:LogEntry[], sessionLabel:string, captureFps:number):PhaseDurationResult{
  const byEvent = latestEventEntries(entries,sessionLabel)
  const gap = (from:string,to:string):number|null=>{
    const a=byEvent.get(from), b=byEvent.get(to)
    if (!a||!b||a.time==null||b.time==null) return null
    return videoToRealSec(b.time-a.time,captureFps)
  }
  // The chain runs over the events that were actually marked, in the order they happened: fixed list order
  // for most events, marked-time order inside an interchangeable group (leg lift / hand break / leg load).
  // Skipping unmarked events also means the new optional "bottom of back leg loading" mark does not break
  // the durations for pitchers who don't use it (it used to require every neighbouring event to be marked).
  const marked = KEY_EVENTS.map(k=>byEvent.get(k)).filter((e):e is LogEntry=>!!e&&e.time!=null)
  marked.sort((a,b)=>{
    const sameGroup=INTERCHANGEABLE_EVENTS.some(g=>g.includes(a.keyEvent as string)&&g.includes(b.keyEvent as string))
    return sameGroup ? (a.time as number)-(b.time as number) : KEY_EVENTS.indexOf(a.keyEvent as string)-KEY_EVENTS.indexOf(b.keyEvent as string)
  })
  const consecutive:PhaseDuration[] = []
  for (let i=0;i<marked.length-1;i++){
    const from=marked[i].keyEvent as string, to=marked[i+1].keyEvent as string
    const d=gap(from,to)
    if (d!=null) consecutive.push({fromEvent:from,toEvent:to,durationSec:d})
  }
  return {
    consecutive,
    footPlantToRelease:gap('Foot Plant (Weight-Bearing)','Release'),
    merToRelease:gap('Max External Rotation (MER)','Release'),
  }
}

type CameraView = 'side' | 'front' | 'back' | 'aerial'
type Handedness = 'R' | 'L'

type Metrics = {
  frontKnee:number, backKnee:number, elbow:number, trunkTilt:number, hipShoulderSep:number,
  stridePctHt:number|null, strideInches:number|null, hipPx:{x:number,y:number}, time:number,
}

type LogEntry = {
  id:string
  time:number|null
  frontKnee:number|null
  backKnee:number|null
  trunkTilt:number|null
  elbow:number|null
  stridePctHt:number|null
  strideInches:number|null
  hipShoulderSep:number|null
  notes:string|null
  cameraView:string|null
  keyEvent:string|null
  sessionLabel:string|null
  hipPx:{x:number,y:number}|null // only populated for entries logged this session — not persisted in the DB schema
  savedAt?:string
  // The capture frame rate selected when this mark was saved (needs the optional `capture_fps`
  // column; see docs/mechanics-save-sql.md). null for records saved before it existed.
  captureFps?:number|null
}

// The exact row sent to Supabase for one logged frame. Kept as a type so a failed save can be held
// and re-sent unchanged.
type FramePayload = {
  pitcher_id:string, session_label:string|null, camera_view:string, video_timestamp_sec:number|null,
  front_knee_deg:number|null, back_knee_deg:number|null, trunk_tilt_deg:number|null, elbow_deg:number|null,
  stride_pct_ht:number|null, stride_inches:number|null, hip_shoulder_sep_deg:number|null,
  key_event:string|null, notes:string|null, capture_fps:number,
}

// A mechanics_frame_logs row as returned by Supabase (only the columns this tool reads).
type FrameRow = {
  id:string, video_timestamp_sec:number|null, front_knee_deg:number|null, back_knee_deg:number|null,
  trunk_tilt_deg:number|null, elbow_deg:number|null, stride_pct_ht:number|null, stride_inches:number|null,
  hip_shoulder_sep_deg:number|null, notes:string|null, camera_view:string|null, key_event:string|null,
  session_label:string|null, created_at?:string, capture_fps?:number|null,
}

function rowToEntry(r:FrameRow):LogEntry{
  return {
    id:r.id, time:r.video_timestamp_sec, frontKnee:r.front_knee_deg, backKnee:r.back_knee_deg,
    trunkTilt:r.trunk_tilt_deg, elbow:r.elbow_deg, stridePctHt:r.stride_pct_ht, strideInches:r.stride_inches,
    hipShoulderSep:r.hip_shoulder_sep_deg, notes:r.notes, cameraView:r.camera_view, keyEvent:r.key_event,
    sessionLabel:r.session_label, hipPx:null, savedAt:r.created_at, captureFps:r.capture_fps??null,
  }
}

// Postgres / PostgREST codes for "that column does not exist": the optional capture_fps column has
// not been added yet, so the row is saved without it instead of failing.
const MISSING_COLUMN_CODES = ['PGRST204','42703']
const finiteOrNull = (v:number|null|undefined):number|null => (typeof v==='number'&&Number.isFinite(v)) ? v : null

const LM = {
  nose:0, lShoulder:11, rShoulder:12, lElbow:13, rElbow:14, lWrist:15, rWrist:16,
  lHip:23, rHip:24, lKnee:25, rKnee:26, lAnkle:27, rAnkle:28,
}
const BONES:[number,number][] = [
  [LM.lShoulder,LM.rShoulder],[LM.lShoulder,LM.lHip],[LM.rShoulder,LM.rHip],[LM.lHip,LM.rHip],
  [LM.lShoulder,LM.lElbow],[LM.lElbow,LM.lWrist],[LM.rShoulder,LM.rElbow],[LM.rElbow,LM.rWrist],
  [LM.lHip,LM.lKnee],[LM.lKnee,LM.lAnkle],[LM.rHip,LM.rKnee],[LM.rKnee,LM.rAnkle],
]

function toPx(lm:{x:number,y:number}, w:number, h:number){ return {x:lm.x*w, y:lm.y*h} }

// Resolves every tracked landmark to pixel space, substituting a manually-dragged
// correction where one exists for this frame instead of MediaPipe's raw position.
function resolvePoints(lms:any[], overrides:Record<number,{x:number,y:number}>, w:number, h:number):Record<number,{x:number,y:number}>{
  const pts:Record<number,{x:number,y:number}> = {}
  for (const idx of Object.values(LM)) pts[idx] = overrides[idx] ?? toPx(lms[idx],w,h)
  return pts
}

// Where the video bitmap actually sits inside the canvas element. The canvas is styled
// `object-fit: contain`, so if the element's shape differs from the video's (a portrait iPhone
// clip, a 4:3 clip, or a height-capped box) the bitmap is letterboxed and a plain
// rect-to-bitmap ratio lands every touch in the wrong place. `scale` is CSS pixels per bitmap
// pixel; its inverse converts "a finger-sized target in CSS pixels" into bitmap pixels.
function canvasGeometry(canvas:HTMLCanvasElement):{left:number,top:number,scale:number}|null{
  const rect=canvas.getBoundingClientRect()
  if (!rect.width||!rect.height||!canvas.width||!canvas.height) return null
  const scale=Math.min(rect.width/canvas.width, rect.height/canvas.height)
  return {left:rect.left+(rect.width-canvas.width*scale)/2, top:rect.top+(rect.height-canvas.height*scale)/2, scale}
}

function getCanvasPoint(e:{clientX:number,clientY:number}, canvas:HTMLCanvasElement):{x:number,y:number}{
  const g=canvasGeometry(canvas)
  if (!g) return {x:0,y:0}
  return {x:(e.clientX-g.left)/g.scale, y:(e.clientY-g.top)/g.scale}
}

// A fingertip covers roughly 40-50 CSS pixels; this is the radius (CSS px) within which a touch
// grabs the nearest joint marker. Deliberately generous so a marker is easy to pick up.
const MARKER_GRAB_RADIUS_CSS_PX = 30

const LM_LABEL:Record<number,string> = {
  [LM.nose]:'Head', [LM.lShoulder]:'L shoulder', [LM.rShoulder]:'R shoulder', [LM.lElbow]:'L elbow', [LM.rElbow]:'R elbow',
  [LM.lWrist]:'L wrist', [LM.rWrist]:'R wrist', [LM.lHip]:'L hip', [LM.rHip]:'R hip', [LM.lKnee]:'L knee', [LM.rKnee]:'R knee',
  [LM.lAnkle]:'L ankle', [LM.rAnkle]:'R ankle',
}

function lineAngleFromVertical(P1:{x:number,y:number},P2:{x:number,y:number}){
  const dx=P2.x-P1.x, dy=P2.y-P1.y
  return Math.atan2(Math.abs(dx),Math.abs(dy))*180/Math.PI
}
function lineAngleFromHorizontal(P1:{x:number,y:number},P2:{x:number,y:number}){
  const dx=P2.x-P1.x, dy=P2.y-P1.y
  return Math.atan2(Math.abs(dy),Math.abs(dx))*180/Math.PI
}

function computeMetricsFor(pts:Record<number,{x:number,y:number}>, cfg:{handedness:Handedness,pxPerInch:number|null,heightIn:string}, currentTime:number):Metrics{
  const throwsR = cfg.handedness==='R'
  const frontKneeIdx = throwsR ? [LM.lHip,LM.lKnee,LM.lAnkle] : [LM.rHip,LM.rKnee,LM.rAnkle]
  const backKneeIdx  = throwsR ? [LM.rHip,LM.rKnee,LM.rAnkle] : [LM.lHip,LM.lKnee,LM.lAnkle]
  const elbowIdx     = throwsR ? [LM.rShoulder,LM.rElbow,LM.rWrist] : [LM.lShoulder,LM.lElbow,LM.lWrist]
  const P=(i:number)=>pts[i]
  const frontKnee = angleAt(P(frontKneeIdx[0]),P(frontKneeIdx[1]),P(frontKneeIdx[2]))
  const backKnee  = angleAt(P(backKneeIdx[0]),P(backKneeIdx[1]),P(backKneeIdx[2]))
  const elbow     = angleAt(P(elbowIdx[0]),P(elbowIdx[1]),P(elbowIdx[2]))
  const midShoulder = {x:(P(LM.lShoulder).x+P(LM.rShoulder).x)/2, y:(P(LM.lShoulder).y+P(LM.rShoulder).y)/2}
  const midHip = {x:(P(LM.lHip).x+P(LM.rHip).x)/2, y:(P(LM.lHip).y+P(LM.rHip).y)/2}
  const trunkTilt = lineAngleFromVertical(midHip,midShoulder)
  const shoulderLineAngle = lineAngleFromHorizontal(P(LM.lShoulder),P(LM.rShoulder))
  const hipLineAngle = lineAngleFromHorizontal(P(LM.lHip),P(LM.rHip))
  const hipShoulderSep = Math.abs(shoulderLineAngle-hipLineAngle)
  const anklePx = Math.abs(P(LM.lAnkle).x-P(LM.rAnkle).x)
  const strideInches = cfg.pxPerInch ? anklePx/cfg.pxPerInch : null
  const heightNum = parseFloat(cfg.heightIn)
  const stridePctHt = (strideInches && heightNum) ? (strideInches/heightNum*100) : null
  return {frontKnee,backKnee,elbow,trunkTilt,hipShoulderSep,stridePctHt,strideInches,hipPx:midHip,time:currentTime}
}

// `px` = bitmap pixels per CSS pixel. The canvas bitmap is the video's native size (e.g. 1920 wide)
// but is shown ~400 CSS px wide on a phone, so a fixed "4" would draw a 1.5 px dot. Everything is
// sized in CSS pixels and multiplied by `px`, so markers look the same size on every screen.
function drawSkeleton(ctx:CanvasRenderingContext2D, pts:Record<number,{x:number,y:number}>, overrides:Record<number,{x:number,y:number}>, px=1, activeIdx:number|null=null){
  ctx.lineWidth=2.5*px
  ctx.strokeStyle=C.gold
  BONES.forEach(([a,b])=>{
    const A=pts[a], B=pts[b]
    ctx.beginPath(); ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y); ctx.stroke()
  })
  Object.values(LM).forEach(i=>{
    const P=pts[i]
    const overridden=!!overrides[i]
    ctx.fillStyle=overridden?C.red:C.text
    ctx.beginPath(); ctx.arc(P.x,P.y,(overridden?7:5.5)*px,0,Math.PI*2); ctx.fill()
    ctx.strokeStyle='rgba(13,17,23,0.85)'; ctx.lineWidth=1.5*px
    ctx.beginPath(); ctx.arc(P.x,P.y,(overridden?7:5.5)*px,0,Math.PI*2); ctx.stroke()
    if (overridden){
      ctx.strokeStyle=C.red; ctx.lineWidth=2*px
      ctx.beginPath(); ctx.arc(P.x,P.y,12*px,0,Math.PI*2); ctx.stroke()
    }
  })
  // The marker being dragged: a big ring so it is visible around the fingertip, plus a name tag
  // drawn well above it so the finger does not hide what is being moved.
  if (activeIdx!=null && pts[activeIdx]){
    const P=pts[activeIdx]
    ctx.strokeStyle=C.gold; ctx.lineWidth=2.5*px
    ctx.beginPath(); ctx.arc(P.x,P.y,22*px,0,Math.PI*2); ctx.stroke()
    const label=LM_LABEL[activeIdx]??''
    if (label){
      ctx.font=`bold ${13*px}px system-ui,-apple-system,sans-serif`
      const w=ctx.measureText(label).width+14*px, h=22*px
      let tx=P.x-w/2; const ty=Math.max(2*px,P.y-58*px)
      tx=Math.max(2*px,Math.min(ctx.canvas.width-w-2*px,tx))
      ctx.fillStyle='rgba(13,17,23,0.92)'; ctx.fillRect(tx,ty,w,h)
      ctx.strokeStyle=C.gold; ctx.lineWidth=1*px; ctx.strokeRect(tx,ty,w,h)
      ctx.fillStyle=C.gold; ctx.textBaseline='middle'; ctx.fillText(label,tx+7*px,ty+h/2)
    }
  }
}

function confidenceBadge(metric:string, view:CameraView):'reliable'|'estimate'{
  const reliableFromSide = ['frontKnee','backKnee','trunkTilt','elbow','stridePctHt']
  const reliableFromFrontBack = ['hipShoulderSep','elbow']
  // Aerial (directly overhead) sees rotation in the horizontal plane cleanly but foreshortens
  // the vertical bend angles (knee/elbow flexion, trunk tilt) that side view reads reliably --
  // a judgment call documented here, not a validated accuracy claim like the badge implies
  // for side/front/back below.
  const reliableFromAerial = ['hipShoulderSep']
  if (view==='side') return reliableFromSide.includes(metric) ? 'reliable' : 'estimate'
  if (view==='aerial') return reliableFromAerial.includes(metric) ? 'reliable' : 'estimate'
  return reliableFromFrontBack.includes(metric) ? 'reliable' : 'estimate'
}

function loadScript(src:string):Promise<void>{
  return new Promise((resolve,reject)=>{
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return }
    const s=document.createElement('script')
    s.src=src; s.crossOrigin='anonymous'
    s.onload=()=>resolve()
    s.onerror=()=>reject(new Error(`failed to load ${src}`))
    document.head.appendChild(s)
  })
}

// pose.js's own onload fires before window.Pose exists — the file itself dynamically
// loads further sub-scripts (the wasm/asset bundles) and only defines window.Pose once
// those finish. Poll instead of assuming it's ready the instant the outer script loads.
function waitForGlobal(name:string, timeoutMs=15000):Promise<any>{
  return new Promise((resolve,reject)=>{
    const start=Date.now()
    const check=()=>{
      const val=(window as any)[name]
      if (typeof val==='function'){ resolve(val); return }
      if (Date.now()-start>timeoutMs){ reject(new Error(`window.${name} did not become available within ${timeoutMs}ms`)); return }
      setTimeout(check,100)
    }
    check()
  })
}

// Settings that rarely change between clips are remembered per athlete on this device (not the capture
// rate: a wrong remembered rate would silently scale every duration).
const settingsKey=(pitcherId:string)=>`mechanics-settings:${pitcherId}`

function computeSpeedLabel(a:LogEntry|undefined, b:LogEntry|undefined, pxPerInch:number|null, captureFps:number):string{
  if (!a||!b||a.id===b.id) return '—'
  if (!a.hipPx||!b.hipPx) return 'Pixel position only available for entries logged this session'
  const dt=videoToRealSec(Math.abs((b.time??0)-(a.time??0)),captureFps) // real seconds, not slowed-video seconds
  if (dt===0) return '—'
  const dPx=Math.hypot(b.hipPx.x-a.hipPx.x, b.hipPx.y-a.hipPx.y)
  if (pxPerInch){
    const mph=(dPx/pxPerInch/dt)*0.0568182
    return `${mph.toFixed(1)} mph`
  }
  return `${(dPx/dt).toFixed(0)} px/s (uncalibrated)`
}

// Timecode shown under the video: real seconds (video time / slow-motion factor).
const fmtRealTime = (videoSec:number, captureFps:number)=>videoToRealSec(videoSec,captureFps).toFixed(3)+'s'

const inpBase:React.CSSProperties = {width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'8px 10px',fontSize:13,color:C.text,outline:'none'}
const lbl:React.CSSProperties = {fontSize:10,color:C.textMuted,fontWeight:600,marginBottom:4,textTransform:'uppercase' as const,letterSpacing:'0.5px',display:'block'}

// `coach` shows the extra tools only a coach needs (per-frame logging, the full angle table, CSV export, the
// hip-speed comparison). Athletes get the short version: video, timeline, setup summary, and results.
export default function PitchMechanics2D({pitcherId,coach=false}:{pitcherId:string,coach?:boolean}){
  const supabase=createClient()

  const [scriptsReady,setScriptsReady]=useState(false)
  const [scriptError,setScriptError]=useState('')
  const [videoLoaded,setVideoLoaded]=useState(false)
  const [statusLine,setStatusLine]=useState({text:'Loading pose-tracking library…',kind:'loading' as 'idle'|'loading'|'ready'})
  const [isPlaying,setIsPlaying]=useState(false)
  const [dragOver,setDragOver]=useState(false)
  const [view,setView]=useState<CameraView>('side')
  const [handedness,setHandedness]=useState<Handedness>('R')
  const [fps,setFps]=useState('30')
  const [heightIn,setHeightIn]=useState('')
  const [pxPerInch,setPxPerInch]=useState<number|null>(null)
  const [calibStatus,setCalibStatus]=useState({text:'Not calibrated — stride length and hip speed will show in pixels, not inches. Enter the athlete\'s height above, pause on a frame where they\'re standing fully upright, then hit "Calibrate."',calibrated:false})
  const [latestMetrics,setLatestMetrics]=useState<Metrics|null>(null)
  const [logEntries,setLogEntries]=useState<LogEntry[]>([])
  const [logsLoading,setLogsLoading]=useState(true)
  const [rowA,setRowA]=useState('')
  const [rowB,setRowB]=useState('')
  const [prepOpen,setPrepOpen]=useState(false)
  const [setupOpen,setSetupOpen]=useState(false)
  const [angleOpen,setAngleOpen]=useState(coach)
  const [marksOpen,setMarksOpen]=useState(false)
  const [sessionLabel,setSessionLabel]=useState('')
  const [frameNotes,setFrameNotes]=useState('')
  const [showNotes,setShowNotes]=useState(false)
  // Frame Log scope: marks of the session named above (default) or every saved mark.
  const [logScope,setLogScope]=useState<'session'|'all'>('session')
  const [saving,setSaving]=useState(false)
  // Visible result of the last save attempt (a green confirmation or the real error), and any marks
  // that failed to save and are waiting to be retried. Previously a failed save did nothing at all.
  const [saveNotice,setSaveNotice]=useState<{kind:'ok'|'error',text:string}|null>(null)
  const [pending,setPending]=useState<FramePayload[]>([])
  const [poseError,setPoseError]=useState('')
  const [currentTime,setCurrentTime]=useState(0)
  const [videoDuration,setVideoDuration]=useState(0)

  // Layout: two columns only when the component itself is wide (the athlete dashboard is a ~480px
  // phone-width shell even on a desktop screen, so this measures the component, not the window).
  const rootRef=useRef<HTMLDivElement>(null)
  const [wide,setWide]=useState(false)
  // Video shape, so the box can match the clip (portrait or landscape) instead of a fixed 16:9.
  const [videoAspect,setVideoAspect]=useState(16/9)
  useEffect(()=>{
    const el=rootRef.current; if (!el||typeof ResizeObserver==='undefined') return
    const ro=new ResizeObserver(entries=>{ setWide(entries[0].contentRect.width>=720) })
    ro.observe(el)
    return ()=>ro.disconnect()
  },[])
  // iOS Safari zooms the whole page when a text field under 16px is focused; keep fields at 16px on narrow screens.
  const inp:React.CSSProperties={...inpBase,fontSize:wide?13:16}
  // Slow-motion rate the clip was filmed at (see lib/slowMotion.ts). 30 = real time, no conversion.
  const captureFps=parseFloat(fps)||30

  const videoRef=useRef<HTMLVideoElement>(null)
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const scrubRef=useRef<HTMLInputElement>(null)
  const timecodeRef=useRef<HTMLSpanElement>(null)
  const fileInputRef=useRef<HTMLInputElement>(null)
  const poseRef=useRef<any>(null)
  const latestLandmarksRef=useRef<any>(null)
  const latestMetricsRef=useRef<Metrics|null>(null)
  const objectUrlRef=useRef<string|null>(null)
  const isPlayingRef=useRef(false)
  const captureFpsColumnMissingRef=useRef(false)
  // Manual per-frame marker corrections — pixel-space, reset whenever new MediaPipe
  // landmarks arrive (i.e. whenever the video moves to a different frame).
  const markerOverridesRef=useRef<Record<number,{x:number,y:number}>>({})
  // One active drag at a time: which joint, which pointer (finger), and the offset between where
  // the finger first touched and the joint's centre, so the marker does not snap under the finger.
  const dragRef=useRef<{idx:number,pointerId:number,dx:number,dy:number}|null>(null)
  const dragFrameRef=useRef<number|null>(null)
  const configRef=useRef({handedness,pxPerInch,heightIn,fps,view})
  useEffect(()=>{ configRef.current={handedness,pxPerInch,heightIn,fps,view} })
  // Changing the capture rate re-labels the timecode right away (it is otherwise only refreshed on a seek).
  useEffect(()=>{
    const v=videoRef.current
    if (v&&timecodeRef.current) timecodeRef.current.textContent=fmtRealTime(v.currentTime||0,parseFloat(fps)||30)
  },[fps])

  const drawFrame=useCallback(()=>{
    const video=videoRef.current, canvas=canvasRef.current
    if (!video||!canvas) return
    const ctx=canvas.getContext('2d'); if (!ctx) return
    ctx.clearRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(video,0,0,canvas.width,canvas.height)
    const lms=latestLandmarksRef.current
    if (lms){
      const pts=resolvePoints(lms,markerOverridesRef.current,canvas.width,canvas.height)
      const g=canvasGeometry(canvas)
      drawSkeleton(ctx,pts,markerOverridesRef.current,g?1/g.scale:1,dragRef.current?.idx??null)
      const m=computeMetricsFor(pts,configRef.current,video.currentTime)
      latestMetricsRef.current=m
      setLatestMetrics(m)
    }
  },[])

  const onResults=useCallback((results:any)=>{
    latestLandmarksRef.current=results.poseLandmarks||null
    markerOverridesRef.current={} // new frame's tracking — clear any prior frame's manual corrections
    drawFrame()
  },[drawFrame])

  // Pointer events cover mouse, pen, and finger with one code path. (The old mouse-only handlers never
  // fired for a finger drag on iOS: Safari only synthesises mouse events for a tap.) Combined with
  // `touch-action: none` on the canvas, a drag moves the marker instead of scrolling the page.
  const redrawSoon=()=>{
    if (dragFrameRef.current!=null) return
    dragFrameRef.current=requestAnimationFrame(()=>{ dragFrameRef.current=null; drawFrame() })
  }
  const onCanvasPointerDown=(e:React.PointerEvent<HTMLCanvasElement>)=>{
    const canvas=canvasRef.current, lms=latestLandmarksRef.current
    if (!canvas||!lms||dragRef.current) return
    const g=canvasGeometry(canvas); if (!g) return
    const pt=getCanvasPoint(e,canvas)
    const pts=resolvePoints(lms,markerOverridesRef.current,canvas.width,canvas.height)
    let nearest:number|null=null, nearestDist=Infinity
    for (const idx of Object.values(LM)){
      const d=Math.hypot(pts[idx].x-pt.x,pts[idx].y-pt.y)
      if (d<nearestDist){ nearestDist=d; nearest=idx }
    }
    const grabRadius=MARKER_GRAB_RADIUS_CSS_PX/g.scale // finger-sized, in bitmap pixels
    if (nearest==null||nearestDist>grabRadius) return
    e.preventDefault()
    try{ canvas.setPointerCapture(e.pointerId) }catch{ /* capture is best-effort */ }
    dragRef.current={idx:nearest,pointerId:e.pointerId,dx:pts[nearest].x-pt.x,dy:pts[nearest].y-pt.y}
    drawFrame()
  }
  const onCanvasPointerMove=(e:React.PointerEvent<HTMLCanvasElement>)=>{
    const canvas=canvasRef.current, drag=dragRef.current
    if (!drag||!canvas||e.pointerId!==drag.pointerId) return
    const pt=getCanvasPoint(e,canvas)
    // Keep the marker on the picture even if the finger slides off the edge.
    const x=Math.max(0,Math.min(canvas.width,pt.x+drag.dx)), y=Math.max(0,Math.min(canvas.height,pt.y+drag.dy))
    markerOverridesRef.current={...markerOverridesRef.current,[drag.idx]:{x,y}}
    redrawSoon()
  }
  const endDrag=(e:React.PointerEvent<HTMLCanvasElement>)=>{
    const canvas=canvasRef.current, drag=dragRef.current
    if (!drag||e.pointerId!==drag.pointerId) return
    dragRef.current=null
    try{ canvas?.releasePointerCapture(e.pointerId) }catch{ /* already released */ }
    drawFrame()
  }
  const resetCorrections=()=>{ markerOverridesRef.current={}; drawFrame() }
  useEffect(()=>()=>{ if (dragFrameRef.current!=null) cancelAnimationFrame(dragFrameRef.current) },[])

  useEffect(()=>{
    let cancelled=false
    // Pinned to a known-good version — the unversioned "@mediapipe/pose/pose.js" CDN URL
    // resolves to whatever the latest npm release is at request time, which can silently
    // change the exposed API shape. Pin both the script and locateFile to the same version.
    const POSE_VERSION='0.5.1675469404'
    loadScript(`https://cdn.jsdelivr.net/npm/@mediapipe/pose@${POSE_VERSION}/pose.js`).then(()=>waitForGlobal('Pose')).then((PoseCtor)=>{
      if (cancelled) return
      const pose=new PoseCtor({locateFile:(f:string)=>`https://cdn.jsdelivr.net/npm/@mediapipe/pose@${POSE_VERSION}/${f}`})
      pose.setOptions({modelComplexity:1,smoothLandmarks:true,minDetectionConfidence:0.5,minTrackingConfidence:0.5})
      pose.onResults(onResults)
      poseRef.current=pose
      setScriptsReady(true)
      setStatusLine({text:'Waiting for video…',kind:'idle'})
    }).catch((err:any)=>{
      if (cancelled) return
      setScriptError(`Couldn't load the pose-tracking library (${err.message}). Check your connection and reload this tab.`)
      setStatusLine({text:'Pose-tracking library failed to load.',kind:'loading'})
    })
    return ()=>{cancelled=true}
  },[onResults])

  const fetchLogs=useCallback(async()=>{
    setLogsLoading(true)
    const {data}=await supabase.from('mechanics_frame_logs').select('*').eq('pitcher_id',pitcherId).order('created_at',{ascending:false}).limit(100)
    const rows:LogEntry[]=(data||[]).map(rowToEntry)
    setLogEntries(rows)
    setLogsLoading(false)
  },[pitcherId,supabase])

  // Permanently deletes ONE saved mark (after a confirmation). If the database refuses (for example no
  // delete permission), the mark stays and the real reason is shown.
  const deleteEntry=async(entry:LogEntry)=>{
    const what=entry.keyEvent||'frame'
    if (!window.confirm(`Delete this ${what} mark? It is removed from the database and can't be undone.`)) return
    const {error}=await supabase.from('mechanics_frame_logs').delete().eq('id',entry.id).eq('pitcher_id',pitcherId)
    if (error){
      setSaveNotice({kind:'error',text:`Couldn't delete the mark: ${describeSaveError(error)}`})
      return
    }
    setLogEntries(prev=>prev.filter(e=>e.id!==entry.id))
    setRowA(a=>a===entry.id?'':a); setRowB(b=>b===entry.id?'':b)
    setSaveNotice({kind:'ok',text:`Deleted the ${what} mark.`})
  }

  // Remember handedness / camera view / height for this athlete on this device.
  useEffect(()=>{
    try{
      const raw=window.localStorage.getItem(settingsKey(pitcherId)); if (!raw) return
      const s=JSON.parse(raw)
      // One-time restore of saved settings after mount (reading storage during render would not match the server render).
      /* eslint-disable react-hooks/set-state-in-effect */
      if (s.handedness==='R'||s.handedness==='L') setHandedness(s.handedness)
      if (['side','front','back','aerial'].includes(s.view)) setView(s.view)
      if (typeof s.heightIn==='string') setHeightIn(s.heightIn)
      /* eslint-enable react-hooks/set-state-in-effect */
    }catch{ /* storage can be unavailable (private mode); the tool works without it */ }
  },[pitcherId])
  useEffect(()=>{
    try{ window.localStorage.setItem(settingsKey(pitcherId),JSON.stringify({handedness,view,heightIn})) }catch{ /* optional */ }
  },[pitcherId,handedness,view,heightIn])

  useEffect(()=>{ fetchLogs() },[fetchLogs])

  const analyzeCurrentFrame=useCallback(async()=>{
    const pose=poseRef.current, video=videoRef.current
    if (!pose||!video) return
    // A thrown error here used to vanish (an unhandled rejection), leaving the skeleton blank and
    // Log Frame silently disabled. Surface it so it is clear why nothing can be saved.
    try{
      await pose.send({image:video})
      setPoseError('')
    }catch(err:unknown){
      console.error('pose.send failed',err)
      setPoseError(`Pose tracking couldn't read this frame on this device (${err instanceof Error?err.message:String(err)}).`)
    }
  },[])

  // If the pose library finishes loading after the clip, read the first frame then. Otherwise the
  // skeleton never appears until the user happens to step or play, and nothing can be logged.
  useEffect(()=>{
    const video=videoRef.current
    if (scriptsReady&&videoLoaded&&video&&video.readyState>=2&&!latestLandmarksRef.current) analyzeCurrentFrame()
  },[scriptsReady,videoLoaded,analyzeCurrentFrame])

  const seekAndAnalyze=useCallback(()=>{
    const video=videoRef.current; if (!video) return
    if (timecodeRef.current) timecodeRef.current.textContent=fmtRealTime(video.currentTime,parseFloat(configRef.current.fps)||30)
    setCurrentTime(video.currentTime)
    const handler=()=>{ video.removeEventListener('seeked',handler); analyzeCurrentFrame() }
    video.addEventListener('seeked',handler)
  },[analyzeCurrentFrame])

  const loadVideoFile=useCallback((file:File)=>{
    const video=videoRef.current; if (!video) return
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    const url=URL.createObjectURL(file)
    objectUrlRef.current=url
    video.src=url
    setVideoLoaded(true)
    setCurrentTime(0); setVideoDuration(0)
    // Phase durations are matched by session label, so give a new clip one automatically (still editable).
    setSessionLabel(prev=>prev||`${new Date().toISOString().slice(0,10)} · ${file.name}`)
    setStatusLine({text:`Loading "${file.name}" (${(file.size/1024/1024).toFixed(0)}MB)…`,kind:'loading'})

    const loadTimeout=setTimeout(()=>{
      setStatusLine({text:`Still not loading after 15s — this file's format/codec probably isn't supported by this browser. Try opening this tab on the iPhone/Safari, or re-export the clip as .mp4 (H.264) and upload it again.`,kind:'loading'})
    },15000)

    video.onerror=()=>{
      clearTimeout(loadTimeout)
      const err=video.error
      setStatusLine({text:`Couldn't load this video (error code ${err?err.code:'?'}) — this browser can't decode its format/codec (common with iPhone HEVC clips in Chrome on Windows). Open this tab on the iPhone/Safari, or re-export the clip as .mp4 (H.264) and upload it again.`,kind:'loading'})
    }

    video.onloadedmetadata=()=>{
      clearTimeout(loadTimeout)
      setVideoDuration(video.duration)
      const canvas=canvasRef.current
      if (canvas){ canvas.width=video.videoWidth; canvas.height=video.videoHeight }
      if (video.videoWidth&&video.videoHeight) setVideoAspect(video.videoWidth/video.videoHeight)
      if (scrubRef.current){ scrubRef.current.max=String(video.duration); scrubRef.current.step=String(FRAME_STEP_VIDEO_SEC) }
      setStatusLine({text:'Ready. Tracking runs as you play or step through frames.',kind:'ready'})
      seekAndAnalyze()
      // iOS Safari does not decode a frame until the video is played or seeked, and seekAndAnalyze only
      // reads a frame after a seek happens, so nothing was analysed on load. A tiny seek forces the first
      // frame to decode and fires the 'seeked' event; the timer is a fallback if iOS never fires it.
      if (video.duration>0.01) video.currentTime=0.001
      setTimeout(()=>{ if (!latestLandmarksRef.current) analyzeCurrentFrame() },2500)
    }
  },[seekAndAnalyze,analyzeCurrentFrame])

  const onFileChange=(e:React.ChangeEvent<HTMLInputElement>)=>{ if (e.target.files?.[0]) loadVideoFile(e.target.files[0]) }
  const onDrop=(e:React.DragEvent)=>{ e.preventDefault(); setDragOver(false); if (e.dataTransfer.files?.[0]) loadVideoFile(e.dataTransfer.files[0]) }
  const onDragOver=(e:React.DragEvent)=>{ e.preventDefault(); setDragOver(true) }
  const onDragLeave=()=>setDragOver(false)

  const playLoop=useCallback(()=>{
    const video=videoRef.current
    if (!isPlayingRef.current||!video) return
    if (video.paused||video.ended){ isPlayingRef.current=false; setIsPlaying(false); return }
    analyzeCurrentFrame().then(()=>{
      if (scrubRef.current) scrubRef.current.value=String(video.currentTime)
      if (timecodeRef.current) timecodeRef.current.textContent=fmtRealTime(video.currentTime,parseFloat(configRef.current.fps)||30)
      setCurrentTime(video.currentTime)
      requestAnimationFrame(playLoop)
    })
  },[analyzeCurrentFrame])

  const togglePlay=()=>{
    const video=videoRef.current; if (!video) return
    if (isPlayingRef.current){ video.pause(); isPlayingRef.current=false; setIsPlaying(false) }
    else {
      // play() returns a promise that iOS can reject; only mark the video as playing once it really is.
      video.play().then(()=>{ isPlayingRef.current=true; setIsPlaying(true); playLoop() })
        .catch((err:unknown)=>{ console.error('video.play failed',err); isPlayingRef.current=false; setIsPlaying(false) })
    }
  }

  // One displayed frame, in video time. The slow-motion rate does NOT change how far one frame is on the
  // video's clock (a 240 fps clip plays at ~30 fps, so a frame is 1/30 of a video second); it only changes
  // how much REAL time that is. Same convention as the jump tools. (This used to step by 1/fps of the selected
  // capture rate, which at "240" moved 1/8 of a displayed frame per tap.)
  const stepFrame=(dir:number)=>{
    const video=videoRef.current; if (!video) return
    video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+dir*FRAME_STEP_VIDEO_SEC))
    seekAndAnalyze()
  }

  const onScrub=(e:React.ChangeEvent<HTMLInputElement>)=>{
    const video=videoRef.current; if (!video) return
    video.currentTime=parseFloat(e.target.value)
    seekAndAnalyze()
  }

  const calibrate=()=>{
    const lms=latestLandmarksRef.current, canvas=canvasRef.current, video=videoRef.current
    if (!lms||!canvas) return
    const h=parseFloat(heightIn)
    if (!h){ setCalibStatus({text:'Enter athlete height first.',calibrated:false}); return }
    const pts=resolvePoints(lms,markerOverridesRef.current,canvas.width,canvas.height)
    const anklePx=(pts[LM.lAnkle].y+pts[LM.rAnkle].y)/2
    const nosePx=pts[LM.nose].y
    const pixelSpan=Math.abs(anklePx-nosePx)*1.06
    const ratio=pixelSpan/h
    setPxPerInch(ratio)
    setCalibStatus({text:`Calibrated at t=${video?video.currentTime.toFixed(2):'0'}s — ${ratio.toFixed(2)} px/in. Re-calibrate if the pitcher moves toward/away from the camera.`,calibrated:true})
  }

  // One place that talks to Supabase for a frame log. The optional capture_fps column (so a reopened
  // session knows its slow-motion rate; see docs/mechanics-save-sql.md) may not exist yet: if the
  // database says the column is missing, the same row is re-sent without it so saving still works
  // before and after that column is added.
  const insertFrame=async(payload:FramePayload)=>{
    const send=(p:Record<string,unknown>)=>supabase.from('mechanics_frame_logs').insert(p).select().single()
    const withoutFps:Record<string,unknown>={...payload}; delete withoutFps.capture_fps
    if (captureFpsColumnMissingRef.current) return send(withoutFps)
    const first=await send({...payload})
    if (first.error&&(MISSING_COLUMN_CODES.includes(first.error.code)||/capture_fps/i.test(first.error.message||''))){
      const second=await send(withoutFps)
      if (!second.error) captureFpsColumnMissingRef.current=true
      return second
    }
    return first
  }
  const describeSaveError=(error:{message?:string,code?:string}|null|undefined)=>
    `${error?.message||'no response from the server'}${error?.code?` (code ${error.code})`:''}`
  const commitSaved=(row:FrameRow, payload:FramePayload, hipPx:{x:number,y:number}|null)=>{
    setLogEntries(prev=>[{...rowToEntry(row),hipPx,captureFps:payload.capture_fps},...prev])
  }

  const logFrame=async(eventOverride?:string)=>{
    const m=latestMetricsRef.current
    if (!m){
      setSaveNotice({kind:'error',text:'Nothing to save yet: pose tracking has no reading for this frame. Step or scrub the video until the skeleton appears on the athlete.'})
      return
    }
    const eventToLog=eventOverride??''
    const capture=parseFloat(fps)||30
    // NaN/Infinity from a degenerate joint reading would be sent as null and could break a NOT NULL column; send null on purpose.
    const payload:FramePayload={
      pitcher_id:pitcherId,
      session_label:sessionLabel||null,
      camera_view:view,
      video_timestamp_sec:finiteOrNull(m.time),
      front_knee_deg:finiteOrNull(m.frontKnee),
      back_knee_deg:finiteOrNull(m.backKnee),
      trunk_tilt_deg:finiteOrNull(m.trunkTilt),
      elbow_deg:finiteOrNull(m.elbow),
      stride_pct_ht:finiteOrNull(m.stridePctHt),
      stride_inches:finiteOrNull(m.strideInches),
      hip_shoulder_sep_deg:finiteOrNull(m.hipShoulderSep),
      key_event:eventToLog||null,
      notes:frameNotes||null,
      capture_fps:capture,
    }
    setSaving(true); setSaveNotice(null)
    const {data,error}=await insertFrame(payload)
    setSaving(false)
    if (error||!data){
      console.error('mechanics: failed to save frame log',error)
      setPending(p=>[...p,payload])
      setSaveNotice({kind:'error',text:`Couldn't save: ${describeSaveError(error)}. Your mark is held on this screen. Tap Retry save, and keep this page open until it saves.`})
      return
    }
    commitSaved(data,payload,m.hipPx)
    setFrameNotes('')
    setSaveNotice({kind:'ok',text:`Saved ${eventToLog||'frame'} at ${videoToRealSec(m.time,capture).toFixed(3)} s (real time).`})
  }

  const retryPending=async()=>{
    if (!pending.length||saving) return
    setSaving(true); setSaveNotice(null)
    const stillFailing:FramePayload[]=[]
    let lastError=''
    for (const p of pending){
      const {data,error}=await insertFrame(p)
      if (error||!data){ stillFailing.push(p); lastError=describeSaveError(error) }
      else commitSaved(data,p,null)
    }
    setPending(stillFailing); setSaving(false)
    setSaveNotice(stillFailing.length
      ? {kind:'error',text:`Still couldn't save ${stillFailing.length} mark${stillFailing.length!==1?'s':''}: ${lastError}`}
      : {kind:'ok',text:'All held marks are saved.'})
  }

  const exportCsv=()=>{
    if (!logEntries.length) return
    // Time(s) stays the raw video-clock time it always was (existing spreadsheets keep working); the
    // two new columns on the right give real seconds and the capture rate used to get there.
    const header='Time(s),FrontKnee,BackKnee,TrunkTilt,Elbow,Stride%Ht,StrideInches,HipShoulderSep(est),CameraView,KeyEvent,Notes,RealTime(s),CaptureFps\n'
    const rows=logEntries.map(e=>{
      const fpsUsed=e.captureFps||captureFps
      return [
        e.time?.toFixed(3)??'', e.frontKnee?.toFixed(1)??'', e.backKnee?.toFixed(1)??'', e.trunkTilt?.toFixed(1)??'',
        e.elbow?.toFixed(1)??'', e.stridePctHt?e.stridePctHt.toFixed(1):'', e.strideInches?e.strideInches.toFixed(1):'',
        e.hipShoulderSep?.toFixed(1)??'', e.cameraView??'', e.keyEvent??'', `"${(e.notes??'').replace(/"/g,'""')}"`,
        e.time!=null?videoToRealSec(e.time,fpsUsed).toFixed(4):'', String(fpsUsed),
      ].join(',')
    })
    const csv=header+rows.join('\n')
    const blob=new Blob([csv],{type:'text/csv'})
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob)
    a.download='mechanics_frame_log.csv'
    a.click()
  }

  // Why Log Frame / Mark cannot be used right now, in plain words (empty when saving is available).
  const blockedReason=!videoLoaded?'Load a video first.'
    :scriptError?'The pose-tracking library did not load, so nothing can be measured. Check your connection and reload this tab.'
    :!scriptsReady?'Pose tracking is still loading. This can take a few seconds the first time.'
    :poseError?poseError
    :!latestMetrics?'Waiting for a pose reading. Step or scrub to a frame until the gold skeleton appears on the athlete; then you can log it.'
    :''
  // Each saved mark is shown in real time using the rate it was saved with (falling back to the rate
  // selected above for older marks that have none), so changing the selector never rewrites old rows.
  const rowRealSec=(e:LogEntry)=>e.time!=null?videoToRealSec(e.time,e.captureFps||captureFps):null
  const visibleEntries=logScope==='session'&&sessionLabel.trim()?logEntries.filter(e=>e.sessionLabel===sessionLabel):logEntries
  const entryA=logEntries.find(e=>e.id===rowA)
  const entryB=logEntries.find(e=>e.id===rowB)
  const speedLabel=computeSpeedLabel(entryA,entryB,pxPerInch,entryA?.captureFps||captureFps)
  const phaseDurations=computePhaseDurations(logEntries,sessionLabel,captureFps)
  const legLoad=latestEventEntries(logEntries,sessionLabel).get(LEG_LOAD_EVENT)
  // The delivery timeline works entirely in REAL seconds (axis, marks, playhead, durations), so what it
  // shows is how long the delivery actually took. Stored marks are video time; they are converted here
  // and converted back when the timeline asks to seek the video.
  const toReal=(videoSec:number)=>videoToRealSec(videoSec,captureFps)
  const markedEvents=Array.from(latestEventEntries(logEntries,sessionLabel).values())
    .filter(e=>e.time!=null).map(e=>({name:e.keyEvent as string,time:toReal(e.time as number)}))
  const seekToReal=(realSec:number)=>{
    const video=videoRef.current; if (!video) return
    video.currentTime=Math.max(0,Math.min(video.duration||0,realToVideoSec(realSec,captureFps)))
    seekAndAnalyze()
  }
  const changeSessionLabel=(label:string)=>{
    setSessionLabel(label)
    // Reopening a saved session: restore the slow-motion rate its marks were saved with, so durations
    // come out right without having to re-pick it. (Only rows saved after capture_fps existed carry it.)
    const saved=logEntries.find(e=>e.sessionLabel===label.trim()&&e.captureFps)
    if (saved?.captureFps) setFps(String(saved.captureFps))
  }

  const statCard=(label:string,value:string,unit:string,metricKey:string,target?:string)=>{
    const badge=confidenceBadge(metricKey,view)
    return (
      <div key={`${label}-${unit}`} style={{background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'12px 14px',position:'relative' as const}}>
        <span style={{position:'absolute' as const,top:10,right:10,fontSize:9,padding:'2px 6px',borderRadius:3,textTransform:'uppercase' as const,letterSpacing:'0.4px',fontWeight:600,background:badge==='reliable'?'rgba(57,211,83,0.15)':'rgba(224,164,56,0.15)',color:badge==='reliable'?C.teal:C.gold,border:`1px solid ${badge==='reliable'?'rgba(57,211,83,0.3)':'rgba(224,164,56,0.3)'}`}}>{badge==='reliable'?'Reliable':'Est.'}</span>
        <div style={{fontSize:11,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.4px',marginBottom:6,paddingRight:52}}>{label}</div>
        <div style={{fontFamily:'monospace',fontSize:24,fontWeight:700,color:C.white,lineHeight:1}}>{value}<span style={{fontSize:12,color:C.textMuted,fontWeight:400,marginLeft:2}}>{unit}</span></div>
        {target&&<div style={{fontSize:10,color:C.textDim,marginTop:6}}>Target: {target}</div>}
      </div>
    )
  }

  // The result of marking the timeline: how long each part of the delivery took, in real seconds.
  // This is the first thing shown under the timeline; everything else is detail.
  const shortName=(n:string)=>EVENT_DEFS.find(e=>e.name===n)?.short??n
  const savedMarks=visibleEntries.filter(e=>e.keyEvent).sort((a,b)=>(rowRealSec(a)??0)-(rowRealSec(b)??0))
  const bigTime=(label:string,sec:number)=>(
    <div key={label} style={{flex:1,minWidth:0,background:C.goldBg,border:`1px solid ${C.goldDim}`,borderRadius:8,padding:'10px 12px'}}>
      <div style={{fontSize:11,color:C.gold,lineHeight:1.3,minHeight:28}}>{label}</div>
      <div style={{fontFamily:'monospace',fontSize:24,fontWeight:700,color:C.white,lineHeight:1.1,marginTop:4}}>{sec.toFixed(3)}<span style={{fontSize:12,color:C.textMuted,fontWeight:400,marginLeft:2}}>s</span></div>
    </div>
  )
  const resultsBlock=(
    <div style={{marginTop:wide?0:14}}>
      <div style={{fontSize:11,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:10,paddingBottom:8,borderBottom:`1px solid ${C.border}`}}>How long each part took</div>
      {phaseDurations.consecutive.length===0 ? (
        <div style={{padding:16,textAlign:'center' as const,color:C.textDim,fontSize:12,lineHeight:1.5,background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8}}>Mark two or more moments on the timeline and the times show up here.</div>
      ) : (
        <>
          {(phaseDurations.footPlantToRelease!=null||phaseDurations.merToRelease!=null)&&(
            <div style={{display:'flex',gap:10,marginBottom:10}}>
              {phaseDurations.footPlantToRelease!=null&&bigTime('Foot plant to release',phaseDurations.footPlantToRelease)}
              {phaseDurations.merToRelease!=null&&bigTime('Max layback to release',phaseDurations.merToRelease)}
            </div>
          )}
          <div style={{background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8,overflow:'hidden'}}>
            {phaseDurations.consecutive.map((d,i)=>(
              <div key={i} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,padding:'9px 12px',borderBottom:i<phaseDurations.consecutive.length-1?`1px solid ${C.border}`:'none'}}>
                <span style={{fontSize:12,color:C.textMuted}}>{shortName(d.fromEvent)} → {shortName(d.toEvent)}</span>
                <span style={{fontFamily:'monospace',fontSize:14,fontWeight:700,color:C.white,flexShrink:0}}>{d.durationSec.toFixed(3)}s</span>
              </div>
            ))}
          </div>
          {captureFps===30&&<div style={{marginTop:8,fontSize:11,color:C.gold,lineHeight:1.5}}>These times assume a normal-speed clip. If you filmed in slow-mo, tap Change above and pick 120 or 240 fps.</div>}
        </>
      )}
      {legLoad&&legLoad.backKnee!=null&&(
        <div style={{marginTop:10,background:'rgba(247,120,186,0.08)',border:'1px solid rgba(247,120,186,0.4)',borderRadius:8,padding:'10px 12px'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}>
            <span style={{fontSize:12,color:'#f778ba'}}>Back knee at the bottom of the load</span>
            <span style={{fontFamily:'monospace',fontSize:14,fontWeight:700,color:C.white,flexShrink:0}}>{legLoad.backKnee.toFixed(0)}°</span>
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:4,lineHeight:1.5}}>Smaller means a deeper sink into the back leg. Compare it with clips from the same camera spot.</div>
        </div>
      )}
    </div>
  )

  return (
    <div ref={rootRef} style={{color:C.text,fontSize:13,minWidth:0,paddingLeft:'env(safe-area-inset-left)',paddingRight:'env(safe-area-inset-right)',paddingBottom:'env(safe-area-inset-bottom)'}}>
      <div style={{fontSize:16,fontWeight:700,color:C.gold,marginBottom:2}}>Delivery Analysis</div>
      <div style={{fontSize:11,color:C.textMuted,marginBottom:12}}>Your video stays on this phone. Only the marks you save are stored.</div>

      {scriptError&&<div style={{color:C.red,fontSize:13,marginBottom:12,padding:10,background:'rgba(248,81,73,0.1)',borderRadius:8}}>{scriptError}</div>}

      <div style={{display:'grid',gridTemplateColumns:wide?'1.4fr 1fr':'minmax(0,1fr)',gap:16}}>
        <div style={{minWidth:0}}>
          {/* Tips panel */}
          <div style={{background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8,marginBottom:14,overflow:'hidden'}}>
            <div onClick={()=>setPrepOpen(o=>!o)} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'10px 14px',cursor:'pointer'}}>
              <div style={{fontSize:12,fontWeight:700,color:C.text,display:'flex',alignItems:'center',gap:8}}>
                <span style={{width:7,height:7,borderRadius:4,background:C.gold,display:'inline-block'}}/>
                Filming tips
              </div>
              <span style={{color:C.textMuted,fontSize:11,transform:prepOpen?'rotate(180deg)':'none'}}>▾</span>
            </div>
            {prepOpen&&(
              <ol style={{margin:0,padding:'0 14px 14px 30px',fontSize:12,color:C.textMuted,lineHeight:1.7}}>
                <li><b style={{color:C.text}}>Film from the side, in landscape,</b> with your whole body in the picture from before leg lift to follow-through.</li>
                <li><b style={{color:C.text}}>Keep the phone still</b> (tripod or a fixed spot) and stand back so your stride stays in the frame.</li>
                <li><b style={{color:C.text}}>Plain background, even light.</b> No one else behind you, no bright light behind you.</li>
              </ol>
            )}
          </div>

          {/* Video box. Before a clip is loaded it is a plain upload card (min-height, so the Choose Video
              button can never be clipped by a fixed 16:9 shape on a narrow phone). Once a clip is loaded
              the box takes the clip's own shape, fills the available width, and is capped to the visible
              screen height with dvh (the iPhone's *dynamic* viewport, which shrinks and grows with
              Safari's toolbar, unlike vh) so a tall portrait clip never pushes the controls off-screen. */}
          <div
            onDrop={onDrop} onDragOver={onDragOver} onDragLeave={onDragLeave}
            style={{position:'relative' as const,...(videoLoaded?{width:`min(100%, calc((100dvh - 96px) * ${videoAspect}))`,aspectRatio:`${videoAspect}`,margin:'0 auto'}:{width:'100%',minHeight:200}),background:'#000',border:`1px solid ${dragOver?C.gold:C.border}`,borderRadius:8,overflow:'hidden',display:'flex',alignItems:'center',justifyContent:'center'}}
          >
            {!videoLoaded&&(
              <div style={{color:C.textMuted,textAlign:'center' as const,fontSize:13,padding:20,zIndex:2}}>
                <b style={{color:C.text}}>Choose a pitching video</b>
                <div>
                  <input ref={fileInputRef} type="file" accept="video/*" style={{display:'none'}} onChange={onFileChange}/>
                  <button onClick={()=>fileInputRef.current?.click()} style={{marginTop:10,padding:'12px 22px',minHeight:44,background:C.gold,color:C.bg,border:'none',borderRadius:8,fontSize:15,fontWeight:700,cursor:'pointer'}}>Choose Video</button>
                </div>
              </div>
            )}
            <video ref={videoRef} playsInline muted preload="auto" style={{display:videoLoaded?'block':'none',position:'absolute' as const,top:0,left:0,width:'100%',height:'100%',objectFit:'contain' as const}}/>
            <canvas
              ref={canvasRef}
              onPointerDown={onCanvasPointerDown} onPointerMove={onCanvasPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
              style={{display:videoLoaded?'block':'none',position:'absolute' as const,top:0,left:0,width:'100%',height:'100%',objectFit:'contain' as const,cursor:videoLoaded?'crosshair':'default',touchAction:'none',WebkitTouchCallout:'none',WebkitUserSelect:'none',userSelect:'none'}}
            />
          </div>

          {videoLoaded&&(
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginTop:8,flexWrap:'wrap' as const}}>
              <span style={{fontSize:11,color:C.textDim}}>If a dot is off a joint, drag it into place.</span>
              <button onClick={resetCorrections} style={{...btnStyle(),fontSize:11,padding:'8px 12px',minHeight:40,flexShrink:0}}>Reset dots</button>
            </div>
          )}

          <div style={{display:'flex',alignItems:'center',gap:10,marginTop:12}}>
            <input ref={scrubRef} type="range" min={0} max={100} defaultValue={0} onChange={onScrub} disabled={!videoLoaded} style={{flex:1,minWidth:0,accentColor:C.gold}}/>
            <span ref={timecodeRef} style={{fontFamily:'monospace',fontSize:12,color:C.textMuted,minWidth:58,textAlign:'right' as const}}>0.000s</span>
          </div>
          <div style={{display:'grid',gridTemplateColumns:coach?'1fr 1fr 1fr 1fr':'1fr 1fr 1fr',gap:8,marginTop:8}}>
            <button onClick={()=>stepFrame(-1)} disabled={!videoLoaded} style={{...btnStyle(),opacity:videoLoaded?1:0.35}}>◀ Frame</button>
            <button onClick={togglePlay} disabled={!videoLoaded} style={{...btnStyle(),opacity:videoLoaded?1:0.35}}>{isPlaying?'⏸ Pause':'▶ Play'}</button>
            <button onClick={()=>stepFrame(1)} disabled={!videoLoaded} style={{...btnStyle(),opacity:videoLoaded?1:0.35}}>Frame ▶</button>
            {coach&&<button onClick={()=>logFrame()} disabled={!videoLoaded||!latestMetrics||saving} style={{...btnStyle(true),opacity:(videoLoaded&&latestMetrics&&!saving)?1:0.35}}>{saving?'Saving…':'Log frame'}</button>}
          </div>

          {/* Save feedback. Saving used to give no sign of success or failure; the real error text and code now show here. */}
          {saveNotice&&(
            <div role="status" style={{marginTop:8,padding:'9px 11px',borderRadius:8,fontSize:12,lineHeight:1.5,background:saveNotice.kind==='ok'?'rgba(57,211,83,0.10)':'rgba(248,81,73,0.10)',border:`1px solid ${saveNotice.kind==='ok'?'rgba(57,211,83,0.35)':'rgba(248,81,73,0.4)'}`,color:saveNotice.kind==='ok'?C.teal:C.red}}>{saveNotice.text}</div>
          )}
          {pending.length>0&&(
            <button onClick={retryPending} disabled={saving} style={{...btnStyle(true),marginTop:8,width:'100%',opacity:saving?0.5:1}}>{saving?'Saving…':`Retry save (${pending.length} held mark${pending.length!==1?'s':''})`}</button>
          )}
          {blockedReason&&!saveNotice&&(
            <div style={{marginTop:8,fontSize:11,color:C.textMuted,lineHeight:1.5}}>{blockedReason}</div>
          )}

          {/* One line that says how the clip is set up, with the full form behind a tap. The frame rate is
              the one setting that changes every time, so it stays visible (and turns amber at 30). */}
          <div style={{background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8,marginTop:14,overflow:'hidden'}}>
            <button onClick={()=>setSetupOpen(o=>!o)} aria-expanded={setupOpen} style={{width:'100%',display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,padding:'10px 14px',minHeight:44,background:'transparent',border:'none',color:C.text,cursor:'pointer',textAlign:'left' as const,touchAction:'manipulation'}}>
              <span style={{fontSize:12,lineHeight:1.5}}>
                {{side:'Side view',front:'Front view',back:'Back view',aerial:'Overhead view'}[view]} · {handedness==='R'?'Right-handed':'Left-handed'} · <span style={{color:captureFps===30?C.gold:C.text,fontWeight:700}}>filmed at {captureFps} fps</span>
              </span>
              <span style={{color:C.gold,fontSize:12,fontWeight:700,flexShrink:0}}>{setupOpen?'Done':'Change'}</span>
            </button>
            {setupOpen&&(
              <div style={{padding:'0 14px 14px',display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
                <div>
                  <label style={lbl}>Camera view</label>
                  <select value={view} onChange={e=>setView(e.target.value as CameraView)} style={inp}>
                    <option value="side">Side view</option>
                    <option value="front">Front view</option>
                    <option value="back">Back view</option>
                    <option value="aerial">Overhead view</option>
                  </select>
                </div>
                <div>
                  <label style={lbl}>Throws</label>
                  <select value={handedness} onChange={e=>setHandedness(e.target.value as Handedness)} style={inp}>
                    <option value="R">Right-handed</option>
                    <option value="L">Left-handed</option>
                  </select>
                </div>
                <div style={{gridColumn:'1/-1'}}>
                  <label style={lbl}>Filmed at (frames per second)</label>
                  <select value={fps} onChange={e=>setFps(e.target.value)} style={inp}>
                    {CAPTURE_FPS_OPTIONS.map(o=><option key={o.fps} value={String(o.fps)}>{o.label}</option>)}
                  </select>
                  <div style={{fontSize:11,color:C.textMuted,lineHeight:1.5,marginTop:6}}>Pick the speed the phone filmed at, not how it plays back. A normal clip is 30. An iPhone slow-mo clip is 120 or 240. This sets how long each part of the delivery really took.</div>
                </div>
                <div>
                  <label style={lbl}>Height (inches)</label>
                  <input type="text" inputMode="decimal" placeholder="e.g. 72" value={heightIn} onChange={e=>setHeightIn(e.target.value)} style={inp}/>
                </div>
                <div>
                  <label style={lbl}>Stride length</label>
                  <button onClick={calibrate} disabled={!videoLoaded} style={{...btnStyle(),width:'100%',opacity:videoLoaded?1:0.35}}>Measure on this frame</button>
                </div>
                <div style={{gridColumn:'1/-1',fontSize:11,color:calibStatus.calibrated?C.teal:C.textMuted,lineHeight:1.5}}>
                  {calibStatus.calibrated?calibStatus.text:'Enter height, then pause on a frame where you are standing tall and tap Measure. This turns stride into a % of your height.'}
                </div>
                <div style={{gridColumn:'1/-1'}}>
                  <label style={lbl}>Name for this clip</label>
                  <input type="text" placeholder="e.g. Bullpen 8/16" value={sessionLabel} onChange={e=>changeSessionLabel(e.target.value)} style={inp}/>
                </div>
                {coach&&(
                  <div style={{gridColumn:'1/-1'}}>
                    {showNotes?(
                      <>
                        <label style={lbl}>Note for the next logged mark</label>
                        <input type="text" placeholder="e.g. front foot open at strike" value={frameNotes} onChange={e=>setFrameNotes(e.target.value)} style={inp}/>
                      </>
                    ):(
                      <button onClick={()=>setShowNotes(true)} style={{...btnStyle(),fontSize:12}}>+ Add a note to the next mark</button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{marginTop:14}}>
            <DeliveryTimeline
              events={EVENT_DEFS} marked={markedEvents} duration={toReal(videoDuration)} currentTime={toReal(currentTime)}
              onSeek={seekToReal} onMark={name=>logFrame(name)} interchangeable={INTERCHANGEABLE_EVENTS}
              canMark={videoLoaded&&!!latestMetrics&&!!sessionLabel.trim()}
              markHint={blockedReason||(!sessionLabel.trim()?'Give this clip a name under Change above so the marks group into one pitch.':'Step or play a frame so pose tracking has a reading, then mark.')}
              busy={saving}
            />
          </div>

          {!wide&&resultsBlock}

          <div style={{fontSize:12,fontFamily:'monospace',color:statusLine.kind==='loading'?C.gold:statusLine.kind==='ready'?C.teal:C.textMuted,marginTop:10}}>{statusLine.text}</div>
        </div>

        <div style={{display:'flex',flexDirection:'column' as const,gap:16,minWidth:0}}>
          {wide&&resultsBlock}
          <div>
            <button onClick={()=>setAngleOpen(o=>!o)} aria-expanded={angleOpen} style={{width:'100%',display:'flex',justifyContent:'space-between',alignItems:'center',minHeight:44,padding:'0 2px 8px',background:'transparent',border:'none',borderBottom:`1px solid ${C.border}`,marginBottom:angleOpen?10:0,cursor:'pointer',touchAction:'manipulation'}}>
              <span style={{fontSize:11,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Joint angles on this frame</span>
              <span style={{color:C.textMuted,fontSize:11}}>{angleOpen?'Hide':'Show'}</span>
            </button>
            {angleOpen&&<div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>
              {latestMetrics?[
                statCard('Front Knee', latestMetrics.frontKnee.toFixed(0), '°', 'frontKnee'),
                statCard('Back Knee', latestMetrics.backKnee.toFixed(0), '°', 'backKnee'),
                statCard('Trunk Tilt', latestMetrics.trunkTilt.toFixed(0), '° fwd', 'trunkTilt'),
                statCard('Elbow', latestMetrics.elbow.toFixed(0), '°', 'elbow'),
                // Stride is just the horizontal gap between the ankles, so it only means something from the side.
                ...(view==='side'?[statCard('Stride Length', latestMetrics.stridePctHt?latestMetrics.stridePctHt.toFixed(0):'—', '%ht', 'stridePctHt', `${STRIDE_TARGET_PCT_HT[0]}–${STRIDE_TARGET_PCT_HT[1]}% ht`)]:[]),
                statCard('Hip-Shoulder Sep', latestMetrics.hipShoulderSep.toFixed(0), '° (est)', 'hipShoulderSep', `${HIP_SHOULDER_SEP_TARGET_DEG[0]}–${HIP_SHOULDER_SEP_TARGET_DEG[1]}°`),
              ]:(
                <div style={{gridColumn:'1/-1',color:C.textDim,fontSize:12,padding:20,textAlign:'center' as const}}>Play or step through a frame to see joint angles.</div>
              )}
            </div>}
          </div>

          {!coach&&(
            <div>
              <button onClick={()=>setMarksOpen(o=>!o)} aria-expanded={marksOpen} style={{width:'100%',display:'flex',justifyContent:'space-between',alignItems:'center',minHeight:44,padding:'0 2px 8px',background:'transparent',border:'none',borderBottom:`1px solid ${C.border}`,marginBottom:marksOpen?10:0,cursor:'pointer',touchAction:'manipulation'}}>
                <span style={{fontSize:11,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Saved marks{sessionLabel.trim()?' for this clip':''} ({savedMarks.length})</span>
                <span style={{color:C.textMuted,fontSize:11}}>{marksOpen?'Hide':'Show'}</span>
              </button>
              {marksOpen&&(savedMarks.length===0?(
                <div style={{padding:16,textAlign:'center' as const,color:C.textDim,fontSize:12,background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8}}>Nothing saved yet. Use the Mark buttons on the timeline.</div>
              ):(
                <div style={{background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8,overflow:'hidden'}}>
                  {savedMarks.map((e,i)=>(
                    <div key={e.id} style={{display:'flex',alignItems:'center',gap:8,padding:'6px 6px 6px 12px',borderBottom:i<savedMarks.length-1?`1px solid ${C.border}`:'none'}}>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontSize:13,color:C.text,fontWeight:600}}>{e.keyEvent}</div>
                        <div style={{fontSize:11,color:C.textMuted,fontFamily:'monospace'}}>{rowRealSec(e)?.toFixed(3)??'—'} s</div>
                      </div>
                      <button aria-label={`Delete the ${e.keyEvent} mark`} onClick={()=>deleteEntry(e)} style={{background:'transparent',border:'none',color:C.red,fontSize:20,minHeight:44,minWidth:44,cursor:'pointer',touchAction:'manipulation'}}>×</button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {coach&&(<div>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10,paddingBottom:8,borderBottom:`1px solid ${C.border}`}}>
              <div style={{fontSize:11,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Frame Log</div>
              <span style={{fontSize:11,color:C.textMuted}}>{logsLoading?'Loading…':`${visibleEntries.length} frame${visibleEntries.length!==1?'s':''}`}</span>
            </div>
            {sessionLabel.trim()&&(
              <div style={{display:'flex',gap:6,marginBottom:10}}>
                {(['session','all'] as const).map(k=>(
                  <button key={k} onClick={()=>setLogScope(k)} style={{...btnStyle(logScope===k),flex:1,fontSize:12}}>{k==='session'?'This session':'All sessions'}</button>
                ))}
              </div>
            )}
            <div style={{display:'flex',gap:8,marginBottom:10,flexWrap:'wrap' as const}}>
              <button onClick={fetchLogs} style={{...btnStyle(),flex:1}}>Refresh</button>
              <button onClick={exportCsv} style={{...btnStyle(),flex:1}}>Export CSV</button>
            </div>
            <div style={{maxHeight:240,overflowY:'auto' as const,overflowX:'auto' as const,border:`1px solid ${C.border}`,borderRadius:8,background:C.bg2}}>
              {visibleEntries.length===0?(
                <div style={{padding:20,textAlign:'center' as const,color:C.textDim,fontSize:12}}>{logEntries.length&&logScope==='session'?'No marks saved for this session label yet.':'Nothing logged yet. Use the Mark buttons on the timeline above, or Log Frame for a single position.'}</div>
              ):(
                <table style={{width:'100%',minWidth:640,borderCollapse:'collapse' as const,fontSize:11,fontFamily:'monospace'}}>
                  <thead><tr style={{borderBottom:`1px solid ${C.border}`}}>
                    {['t (real s)','Fr Knee','Bk Knee','Trunk','Elbow','Stride%','Hip-Shd','Event',''].map(h=><th key={h} style={{padding:'6px 8px',textAlign:'left' as const,color:C.textMuted,fontSize:9,textTransform:'uppercase' as const,whiteSpace:'nowrap' as const}}>{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {visibleEntries.map(e=>(
                      <tr key={e.id} onClick={()=>{setRowA(rowA===e.id?'':rowA||e.id); if(rowA&&rowA!==e.id) setRowB(e.id)}} style={{borderBottom:'1px solid #1a1f28',cursor:'pointer',background:(rowA===e.id||rowB===e.id)?C.bg3:'transparent'}}>
                        <td style={{padding:'6px 8px',color:C.text}}>{rowRealSec(e)?.toFixed(3)??'—'}</td>
                        <td style={{padding:'6px 8px',color:C.text}}>{e.frontKnee?.toFixed(0)??'—'}</td>
                        <td style={{padding:'6px 8px',color:C.text}}>{e.backKnee?.toFixed(0)??'—'}</td>
                        <td style={{padding:'6px 8px',color:C.text}}>{e.trunkTilt?.toFixed(0)??'—'}</td>
                        <td style={{padding:'6px 8px',color:C.text}}>{e.elbow?.toFixed(0)??'—'}</td>
                        <td style={{padding:'6px 8px',color:C.text}}>{e.stridePctHt?e.stridePctHt.toFixed(0):'—'}</td>
                        <td style={{padding:'6px 8px',color:C.text}}>{e.hipShoulderSep?.toFixed(0)??'—'}</td>
                        <td style={{padding:'6px 8px',color:C.gold,whiteSpace:'nowrap' as const}}>{e.keyEvent||'—'}</td>
                        <td style={{padding:'2px 4px'}}><button aria-label="Delete this mark" onClick={ev=>{ev.stopPropagation();deleteEntry(e)}} style={{background:'transparent',border:'none',color:C.red,fontSize:16,minHeight:36,minWidth:36,cursor:'pointer'}}>×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div style={{fontSize:10,color:C.textDim,marginTop:6}}>Tap two rows to compare hip travel speed (shown once the video is calibrated). × deletes a mark.</div>
          </div>)}

          {coach&&pxPerInch&&(<div>
            <div style={{fontSize:11,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:10,paddingBottom:8,borderBottom:`1px solid ${C.border}`}}>Speed Between Logged Frames</div>
            <div style={{display:'flex',gap:8,marginBottom:10}}>
              <select value={rowA} onChange={e=>setRowA(e.target.value)} style={{...inp,flex:1}}>
                <option value="">—</option>
                {visibleEntries.map(e=><option key={e.id} value={e.id}>{rowRealSec(e)?.toFixed(3)??'—'}s</option>)}
              </select>
              <select value={rowB} onChange={e=>setRowB(e.target.value)} style={{...inp,flex:1}}>
                <option value="">—</option>
                {visibleEntries.map(e=><option key={e.id} value={e.id}>{rowRealSec(e)?.toFixed(3)??'—'}s</option>)}
              </select>
            </div>
            <div style={{background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'12px 14px'}}>
              <div style={{fontSize:11,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.4px',marginBottom:6}}>Hip Travel Speed</div>
              <div style={{fontFamily:'monospace',fontSize:20,fontWeight:700,color:C.white}}>{speedLabel}</div>
            </div>
          </div>)}

        </div>
      </div>

      <div style={{fontSize:10,color:C.textDim,textAlign:'center' as const,marginTop:16,paddingTop:12,borderTop:`1px solid ${C.border}`}}>Estimates from one camera. Compare clips filmed from the same spot.</div>
    </div>
  )
}

// minHeight 40: Apple's guidance is ~44pt for a touch target; 12px text with 8px padding was ~32px tall.
function btnStyle(primary?:boolean):React.CSSProperties{
  return primary
    ? {background:C.gold,border:`1px solid ${C.gold}`,color:C.bg,padding:'8px 14px',minHeight:40,borderRadius:6,fontSize:13,fontWeight:700,cursor:'pointer',touchAction:'manipulation'}
    : {background:C.bg3,border:`1px solid ${C.border}`,color:C.text,padding:'8px 12px',minHeight:40,borderRadius:6,fontSize:13,cursor:'pointer',touchAction:'manipulation'}
}
