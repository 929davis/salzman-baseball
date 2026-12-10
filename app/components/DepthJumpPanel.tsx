'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { CAPTURE_FPS_OPTIONS, FRAME_STEP_VIDEO_SEC, videoToRealSec } from '@/lib/slowMotion'
import { calcDepthJump, validateDepthJump, boxHeightLabel } from '@/lib/depthJump'

// Depth (drop) jump: step off a box, land, jump straight back up as fast as you can. Film it, step through
// the video, and mark three moments: first contact, takeoff, landing. The tool gives ground contact time,
// jump height from flight time, and RSI = jump height (m) / contact time (s). This is a separate test from
// the Hop Test, and its RSI is a different number: never compare the two. The video stays on this device.

const C = {
  bg:'#0d1117',bg2:'#161b22',bg3:'#1c2333',border:'#30363d',
  gold:'#e8b84b',teal:'#39d353',red:'#f85149',blue:'#58a6ff',purple:'#a371f7',
  text:'#e6edf3',textMuted:'#7d8590',textDim:'#484f58',white:'#ffffff',
}
const card:React.CSSProperties={background:C.bg2,border:`1px solid ${C.border}`,borderRadius:10,padding:14,marginBottom:12}
const lbl:React.CSSProperties={fontSize:10,color:C.textMuted,fontWeight:600,marginBottom:4,textTransform:'uppercase',letterSpacing:'0.5px',display:'block'}
const inp:React.CSSProperties={width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'10px',fontSize:16,color:C.text,outline:'none'}
const btn=(primary?:boolean,on?:boolean):React.CSSProperties=>({
  background:primary?C.gold:on?'rgba(232,184,75,0.15)':C.bg3,color:primary?C.bg:C.text,
  border:`1px solid ${primary||on?C.gold:C.border}`,borderRadius:8,padding:'8px 12px',minHeight:44,fontSize:13,fontWeight:primary?700:500,cursor:'pointer',touchAction:'manipulation',
})

type MarkKey='contact'|'takeoff'|'landing'
const MARKS:{key:MarkKey,label:string,help:string}[]=[
  {key:'contact',label:'First contact',help:'First frame your feet touch the floor after the box.'},
  {key:'takeoff',label:'Takeoff',help:'Last frame your feet are still on the floor.'},
  {key:'landing',label:'Landing',help:'First frame your feet touch the floor again.'},
]
type SavedRow={ id:string, test_date:string, fps:number, box_height_in:number|null, contact_sec:number, flight_sec:number, jump_height_in:number, rsi_m_per_s:number }

export default function DepthJumpPanel({pitcherId}:{pitcherId:string}){
  const supabase=createClient()
  const videoRef=useRef<HTMLVideoElement>(null)
  const fileRef=useRef<HTMLInputElement>(null)
  const urlRef=useRef<string|null>(null)
  const loadIdRef=useRef(0)

  const [src,setSrc]=useState<string|null>(null)
  const [loadErr,setLoadErr]=useState('')
  const [duration,setDuration]=useState(0)
  const [t,setT]=useState(0)
  const [playing,setPlaying]=useState(false)
  const [fps,setFps]=useState('240')
  const [box,setBox]=useState('')
  const [marks,setMarks]=useState<Partial<Record<MarkKey,number>>>({})
  const [saving,setSaving]=useState(false)
  const [msg,setMsg]=useState<{ok:boolean,text:string}|null>(null)
  const [history,setHistory]=useState<SavedRow[]>([])

  const fetchHistory=useCallback(async()=>{
    const {data}=await supabase.from('depth_jump_results').select('*').eq('pitcher_id',pitcherId).order('created_at',{ascending:false}).limit(30)
    setHistory((data as SavedRow[])||[])
  },[pitcherId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    let alive=true
    supabase.from('depth_jump_results').select('*').eq('pitcher_id',pitcherId).order('created_at',{ascending:false}).limit(30)
      .then(({data})=>{ if (alive) setHistory((data as SavedRow[])||[]) })
    return ()=>{ alive=false }
  },[pitcherId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>()=>{ if (urlRef.current) URL.revokeObjectURL(urlRef.current) },[])

  const loadFile=async(file:File)=>{
    const id=++loadIdRef.current
    setLoadErr(''); setMarks({}); setMsg(null); setDuration(0); setT(0)
    try{
      const blob=new Blob([await file.arrayBuffer()],{type:file.type||'video/mp4'})
      if (id!==loadIdRef.current) return
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      const url=URL.createObjectURL(blob); urlRef.current=url
      setSrc(`${url}#t=0.001`)
    }catch{ setLoadErr("This phone couldn't open that video. Try a shorter clip.") }
  }

  const seek=(to:number)=>{
    const v=videoRef.current; if (!v) return
    v.currentTime=Math.max(0,Math.min(v.duration||0,to)); setT(v.currentTime)
  }
  const togglePlay=()=>{
    const v=videoRef.current; if (!v) return
    if (v.paused) v.play().then(()=>setPlaying(true)).catch(()=>setPlaying(false)); else { v.pause(); setPlaying(false) }
  }
  const setMark=(k:MarkKey)=>{ const v=videoRef.current; if (!v) return; v.pause(); setPlaying(false); setMarks(m=>({...m,[k]:v.currentTime})); setMsg(null) }
  const nudge=(k:MarkKey,frames:number)=>setMarks(m=>m[k]==null?m:{...m,[k]:Math.max(0,(m[k] as number)+frames*FRAME_STEP_VIDEO_SEC)})

  const fpsNum=parseFloat(fps)||30
  const real=(videoSec:number)=>videoToRealSec(videoSec,fpsNum)
  const complete=marks.contact!=null&&marks.takeoff!=null&&marks.landing!=null
  const input=complete?{contactSec:real(marks.contact as number),takeoffSec:real(marks.takeoff as number),landingSec:real(marks.landing as number)}:null
  const problem=input?validateDepthJump(input):null
  const result=input&&!problem?calcDepthJump(input):null
  const boxNum=box.trim()===''?null:parseFloat(box)

  const save=async()=>{
    if (!result) return
    setSaving(true); setMsg(null)
    const {error}=await supabase.from('depth_jump_results').insert({
      pitcher_id:pitcherId,fps:Math.round(fpsNum),box_height_in:boxNum!=null&&Number.isFinite(boxNum)?boxNum:null,
      contact_sec:result.contactSec,flight_sec:result.flightSec,jump_height_in:result.jumpHeightIn,rsi_m_per_s:result.rsi,
    })
    setSaving(false)
    if (error){ setMsg({ok:false,text:`Couldn't save: ${error.message}. Your result is still on screen.`}); return }
    setMsg({ok:true,text:'Saved.'}); setMarks({}); await fetchHistory()
  }
  const remove=async(r:SavedRow)=>{
    if (!window.confirm(`Delete the depth jump from ${r.test_date}? This can't be undone.`)) return
    await supabase.from('depth_jump_results').delete().eq('id',r.id).eq('pitcher_id',pitcherId)
    await fetchHistory()
  }

  return (
    <div style={{color:C.text,fontSize:13}}>
      <div style={{...card,background:'rgba(88,166,255,0.05)',border:'1px solid rgba(88,166,255,0.2)'}}>
        <div style={{fontSize:12,fontWeight:700,color:C.blue,marginBottom:4}}>Depth Jump</div>
        <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6}}>
          Step off a box, land, and jump straight back up as fast as you can. Film it from the side at 240 fps if your phone can (120 works). Then mark three moments on the video. It gives ground contact time, jump height from flight time, and RSI (jump height ÷ contact time). This RSI is a different number from the Hop Test RSI, so don&apos;t compare the two. Your video stays on this phone.
        </div>
      </div>

      <div style={card}>
        <input ref={fileRef} type="file" accept="video/*" style={{display:'none'}}
          onChange={e=>{ const f=e.target.files?.[0]; const el=e.target; if (f) loadFile(f).finally(()=>{ el.value='' }) }}/>
        {!src&&<button onClick={()=>fileRef.current?.click()} style={{...btn(true),width:'100%'}}>Choose video</button>}
        {loadErr&&<div style={{color:C.red,fontSize:12,marginTop:8}}>{loadErr}</div>}
        {src&&(
          <>
            <video ref={videoRef} src={src} playsInline muted preload="auto"
              onLoadedMetadata={e=>{ const d=e.currentTarget.duration; if (Number.isFinite(d)) setDuration(d) }}
              onTimeUpdate={e=>setT(e.currentTarget.currentTime)} onEnded={()=>setPlaying(false)}
              onError={()=>setLoadErr("This phone couldn't play that video.")}
              style={{display:'block',width:'100%',maxHeight:'55dvh',objectFit:'contain',background:'#000',borderRadius:8}}/>
            <div style={{display:'flex',alignItems:'center',gap:8,marginTop:10}}>
              <button onClick={()=>seek(t-FRAME_STEP_VIDEO_SEC)} style={{...btn(),minWidth:44}} aria-label="Back one frame">◀</button>
              <input type="range" min={0} max={duration||1} step={FRAME_STEP_VIDEO_SEC} value={t} onChange={e=>seek(parseFloat(e.target.value))} style={{flex:1,minWidth:0,accentColor:C.gold}}/>
              <button onClick={()=>seek(t+FRAME_STEP_VIDEO_SEC)} style={{...btn(),minWidth:44}} aria-label="Forward one frame">▶</button>
            </div>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:6}}>
              <span style={{fontFamily:'monospace',fontSize:11,color:C.textMuted}}>{t.toFixed(3)} s on the video</span>
              <button onClick={togglePlay} style={{...btn(),minHeight:36,padding:'4px 12px'}}>{playing?'⏸ Pause':'▶ Play'}</button>
            </div>
            <button onClick={()=>{ setSrc(null); setMarks({}); setDuration(0); setT(0) }} style={{background:'none',border:'none',color:C.textMuted,fontSize:12,marginTop:4,cursor:'pointer',minHeight:36}}>Choose a different video</button>
          </>
        )}
      </div>

      {src&&(
        <div style={card}>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:12}}>
            <div>
              <label style={lbl}>Filmed at</label>
              <select value={fps} onChange={e=>setFps(e.target.value)} style={inp}>
                {CAPTURE_FPS_OPTIONS.map(o=><option key={o.fps} value={String(o.fps)}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label style={lbl}>Box height (inches)</label>
              <input type="text" inputMode="decimal" placeholder="e.g. 12" value={box} onChange={e=>setBox(e.target.value)} style={inp}/>
            </div>
          </div>
          {fpsNum===30&&<div style={{fontSize:11,color:C.gold,marginBottom:10,lineHeight:1.5}}>Set to normal speed. If you filmed in slow-mo, pick 120 or 240 or the times will be wrong.</div>}
          {MARKS.map(m=>{
            const v=marks[m.key]
            return (
              <div key={m.key} style={{padding:'8px 0',borderTop:`1px solid ${C.border}`}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}>
                  <div style={{minWidth:0}}>
                    <div style={{fontSize:13,fontWeight:600,color:C.white}}>{m.label}</div>
                    <div style={{fontSize:11,color:C.textMuted,lineHeight:1.4}}>{m.help}</div>
                  </div>
                  <button onClick={()=>setMark(m.key)} style={{...btn(v==null),flexShrink:0}}>{v==null?'Mark here':'Re-mark'}</button>
                </div>
                {v!=null&&(
                  <div style={{display:'flex',alignItems:'center',gap:8,marginTop:6}}>
                    <button onClick={()=>nudge(m.key,-1)} style={{...btn(),minHeight:36,padding:'4px 10px'}}>−1 frame</button>
                    <button onClick={()=>nudge(m.key,1)} style={{...btn(),minHeight:36,padding:'4px 10px'}}>+1 frame</button>
                    <button onClick={()=>seek(v)} style={{...btn(),minHeight:36,padding:'4px 10px'}}>Go to it</button>
                    <span style={{fontFamily:'monospace',fontSize:11,color:C.textMuted}}>{v.toFixed(3)} s</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {problem&&<div style={{color:C.red,fontSize:13,marginBottom:12,padding:10,background:'rgba(248,81,73,0.1)',borderRadius:8}}>{problem}</div>}
      {result&&(
        <div style={{...card,border:'1px solid rgba(163,113,247,0.4)',background:'rgba(163,113,247,0.06)'}}>
          <div style={{fontSize:10,color:C.purple,textTransform:'uppercase',letterSpacing:'0.5px',marginBottom:8}}>Depth jump · timing from video{boxNum!=null&&Number.isFinite(boxNum)?` · ${boxHeightLabel(boxNum)}`:''}</div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:12}}>
            {[
              ['Ground contact',`${result.contactSec.toFixed(3)} s`],
              ['Flight time',`${result.flightSec.toFixed(3)} s`],
              ['Jump height',`${result.jumpHeightIn.toFixed(1)} in`],
              ['RSI',`${result.rsi.toFixed(2)} m/s`],
            ].map(([k,val])=>(
              <div key={k} style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
                <div style={{fontSize:10,color:C.purple,marginBottom:3}}>{k}</div>
                <div style={{fontSize:18,fontWeight:700,color:C.white}}>{val}</div>
              </div>
            ))}
          </div>
          <button onClick={save} disabled={saving} style={{...btn(true),width:'100%',opacity:saving?0.6:1}}>{saving?'Saving…':'Save this jump'}</button>
        </div>
      )}
      {msg&&<div style={{fontSize:13,color:msg.ok?C.teal:C.red,marginBottom:12,lineHeight:1.5}}>{msg.text}</div>}

      {history.length>0&&(
        <div>
          <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:10}}>Depth Jump history</div>
          {history.map(r=>(
            <div key={r.id} style={{...card,padding:'10px 12px',marginBottom:8}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                <span style={{fontSize:13,color:C.textMuted}}>{r.test_date}{r.box_height_in!=null?` · ${r.box_height_in} in box`:''}</span>
                <button onClick={()=>remove(r)} style={{background:'none',border:'none',color:C.red,fontSize:12,cursor:'pointer',minHeight:36}}>Delete</button>
              </div>
              <div style={{display:'flex',gap:12,flexWrap:'wrap',fontSize:12,marginTop:2}}>
                <span style={{color:C.purple,fontWeight:700}}>RSI {r.rsi_m_per_s.toFixed(2)} m/s</span>
                <span style={{color:C.gold}}>↑ {r.jump_height_in.toFixed(1)} in</span>
                <span style={{color:C.blue}}>Contact {r.contact_sec.toFixed(3)} s</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
