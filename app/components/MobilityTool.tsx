'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { loadPoseModel, readLandmarksAt, type PoseModel } from '@/lib/poseRunner'
import {
  MOBILITY_MEASURES, findMeasure, readAngle, toPixelPoints, trunkDirectionDeg, circularMeanDeg, trunkShift,
  findPeakHold, suggestRating, packPose, isSavedPose, ghostPoints, angleChange, GHOST_BONES, GHOST_POINTS,
  SCAN_STEP_SEC, HOLD_SECONDS, TRUNK_SHIFT_FLAG_DEG, type Landmark, type Rating, type SavedPose, type Side,
} from '@/lib/mobility'

// Mobility range from video. Pick one of the screens from the Benchmarks tab that a flat camera can read
// as an angle, film it, and the tool finds the end position you held, reads the joint angle, shows how
// much your torso leaned, and draws your last test as a dashed outline so you can see the change.
// The video never leaves the phone. Angles are ESTIMATES from one camera angle: compare against your own
// last test, not against other people.

const C = {
  bg:'#0d1117',bg2:'#161b22',bg3:'#1c2333',border:'#30363d',
  gold:'#e8b84b',teal:'#39d353',red:'#f85149',blue:'#58a6ff',
  text:'#e6edf3',textMuted:'#7d8590',textDim:'#484f58',white:'#ffffff',
}
const card:React.CSSProperties={background:C.bg2,border:`1px solid ${C.border}`,borderRadius:10,padding:14,marginBottom:12}
const lbl:React.CSSProperties={fontSize:10,color:C.textMuted,fontWeight:600,marginBottom:4,textTransform:'uppercase',letterSpacing:'0.5px',display:'block'}
const btn=(primary?:boolean,on?:boolean):React.CSSProperties=>({
  background:primary?C.gold:on?'rgba(232,184,75,0.15)':C.bg3,color:primary?C.bg:C.text,
  border:`1px solid ${primary||on?C.gold:C.border}`,borderRadius:8,padding:'8px 12px',minHeight:44,fontSize:13,fontWeight:primary?700:500,cursor:'pointer',touchAction:'manipulation',
})
const RATING_COLOR:Record<Rating,string>={Pass:C.teal,Limited:C.gold,Fail:C.red}

type Reading={ t:number, angle:number, held:boolean, shiftDeg:number|null, flagged:boolean, pose:SavedPose|null }
type SavedRow={ id:string, test_date:string, screen_key:string, movement_key:string, side:Side, angle_deg:number, held:boolean, trunk_shift_deg:number|null, rating:Rating|null, pose:unknown, created_at:string }

const screenLabel=(k:string)=>findMeasure(k)?.label??k
const moveLabel=(s:string,m:string)=>findMeasure(s)?.movements.find(x=>x.key===m)?.label??m

export default function MobilityTool({pitcherId}:{pitcherId:string}){
  const supabase=createClient()
  const [screenKey,setScreenKey]=useState(MOBILITY_MEASURES[0].screenKey)
  const [moveKey,setMoveKey]=useState(MOBILITY_MEASURES[0].movements[0].key)
  const [side,setSide]=useState<Side>('right')
  const measure=findMeasure(screenKey)!
  const movement=measure.movements.find(m=>m.key===moveKey)??measure.movements[0]

  const videoRef=useRef<HTMLVideoElement>(null)
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const fileRef=useRef<HTMLInputElement>(null)
  const urlRef=useRef<string|null>(null)
  const modelRef=useRef<PoseModel|null>(null)
  const cancelRef=useRef(false)
  const baselineRef=useRef<number|null>(null)
  const loadIdRef=useRef(0)

  const [src,setSrc]=useState<string|null>(null)
  const [loadErr,setLoadErr]=useState('')
  const [duration,setDuration]=useState(0)
  const [currentT,setCurrentT]=useState(0)
  const [modelState,setModelState]=useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [modelErr,setModelErr]=useState('')
  const [busy,setBusy]=useState<''|'scan'|'read'>('')
  const [scanPct,setScanPct]=useState(0)
  const [note,setNote]=useState('')
  const [shown,setShown]=useState<{lms:Landmark[],angle:number|null}|null>(null)
  const [reading,setReading]=useState<Reading|null>(null)
  const [rating,setRating]=useState<Rating|null>(null)
  const [prev,setPrev]=useState<SavedRow|null>(null)
  const [showGhost,setShowGhost]=useState(true)
  const [history,setHistory]=useState<SavedRow[]>([])
  const [saving,setSaving]=useState(false)
  const [saveMsg,setSaveMsg]=useState<{ok:boolean,text:string}|null>(null)

  // ---- saved results ----------------------------------------------------------------------------
  const fetchHistory=useCallback(async()=>{
    const {data}=await supabase.from('mobility_rom_results').select('*').eq('pitcher_id',pitcherId).order('created_at',{ascending:false}).limit(40)
    setHistory((data as SavedRow[])||[])
  },[pitcherId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    let alive=true
    supabase.from('mobility_rom_results').select('*').eq('pitcher_id',pitcherId).order('created_at',{ascending:false}).limit(40)
      .then(({data})=>{ if (alive) setHistory((data as SavedRow[])||[]) })
    return ()=>{ alive=false }
  },[pitcherId]) // eslint-disable-line react-hooks/exhaustive-deps

  // The most recent saved result for this screen, movement and side: what "last time" means.
  useEffect(()=>{
    let alive=true
    supabase.from('mobility_rom_results').select('*').eq('pitcher_id',pitcherId).eq('screen_key',screenKey).eq('movement_key',moveKey).eq('side',side)
      .order('created_at',{ascending:false}).limit(1)
      .then(({data})=>{ if (alive) setPrev((data&&data[0] as SavedRow)||null) })
    return ()=>{ alive=false }
  },[pitcherId,screenKey,moveKey,side,history.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- video ------------------------------------------------------------------------------------
  const resetResult=()=>{ setReading(null); setRating(null); setShown(null); setNote(''); setSaveMsg(null); baselineRef.current=null }

  const loadFile=async(file:File)=>{
    const id=++loadIdRef.current
    setLoadErr(''); resetResult(); setDuration(0); setCurrentT(0)
    try{
      // Copy into memory first: iPhone Safari is picky about files it streams from the photo library.
      const blob=new Blob([await file.arrayBuffer()],{type:file.type||'video/mp4'})
      if (id!==loadIdRef.current) return
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      const url=URL.createObjectURL(blob)
      urlRef.current=url
      setSrc(`${url}#t=0.001`)
    }catch{
      setLoadErr("This phone couldn't open that video. Try a shorter clip, or film it again.")
    }
  }
  useEffect(()=>()=>{ if (urlRef.current) URL.revokeObjectURL(urlRef.current); cancelRef.current=true },[])

  const seek=(t:number)=>{
    const v=videoRef.current; if (!v) return
    v.currentTime=Math.max(0,Math.min(v.duration||0,t))
    setCurrentT(v.currentTime)
    setShown(null)
  }

  // ---- model ------------------------------------------------------------------------------------
  const ensureModel=async():Promise<PoseModel|null>=>{
    if (modelRef.current) return modelRef.current
    setModelState('loading'); setModelErr('')
    try{
      const {model}=await loadPoseModel()
      modelRef.current=model; setModelState('ready'); return model
    }catch(e){
      setModelState('error'); setModelErr(e instanceof Error?e.message:String(e)); return null
    }
  }

  const sizeOf=()=>{ const v=videoRef.current; return {w:v?.videoWidth||0,h:v?.videoHeight||0} }
  const analyze=(lms:Landmark[]|null)=>{
    const {w,h}=sizeOf()
    if (!lms||!w||!h) return {angle:null,trunk:null}
    const px=toPixelPoints(lms,w,h)
    return {angle:readAngle(movement,side,px),trunk:trunkDirectionDeg(px)}
  }

  // Where the torso was at the start of the clip (the average of three early frames), so a lean during the
  // reach can be told apart from the joint itself moving.
  const getBaseline=async(model:PoseModel):Promise<number|null>=>{
    if (baselineRef.current!=null) return baselineRef.current
    const v=videoRef.current; if (!v) return null
    const dirs:number[]=[]
    for (const t of [0.1,0.2,0.3]){
      const lms=await readLandmarksAt(v,model,Math.min(t,Math.max(0.05,v.duration-0.05)))
      const d=analyze(lms).trunk
      if (d!=null) dirs.push(d)
    }
    baselineRef.current=circularMeanDeg(dirs)
    return baselineRef.current
  }

  const finishReading=(t:number,angle:number,held:boolean,lms:Landmark[],trunk:number|null,baseline:number|null)=>{
    const {w,h}=sizeOf()
    const sh=trunkShift(baseline,trunk)
    setReading({t,angle,held,shiftDeg:sh?sh.shiftDeg:null,flagged:!!sh?.flagged,pose:packPose(lms,w,h)})
    setShown({lms,angle})
    setRating(null); setSaveMsg(null)
  }

  // Look through the whole clip, find the end position that was held, and use it.
  const scan=async()=>{
    const v=videoRef.current; if (!v||!duration) return
    setNote(''); setReading(null); setSaveMsg(null)
    const model=await ensureModel(); if (!model) return
    cancelRef.current=false; setBusy('scan'); setScanPct(0)
    try{
      baselineRef.current=null
      const baseline=await getBaseline(model)
      const samples:{t:number,angle:number|null,lms:Landmark[]|null,trunk:number|null}[]=[]
      const total=Math.max(1,Math.floor((duration-0.1)/SCAN_STEP_SEC))
      for (let i=0;i<=total;i++){
        if (cancelRef.current){ setNote('Stopped.'); return }
        const t=0.05+i*SCAN_STEP_SEC
        if (t>duration-0.02) break
        const lms=await readLandmarksAt(v,model,t)
        const a=analyze(lms)
        samples.push({t,angle:a.angle,lms,trunk:a.trunk})
        setScanPct(Math.round((i/total)*100))
      }
      const hold=findPeakHold(samples.map(s=>({t:s.t,angle:s.angle})))
      if (!hold){ setNote(`Couldn't see your ${movement.label.toLowerCase()} position clearly in this clip. Make sure your whole body is in the picture and film it again.`); return }
      const mid=(hold.startT+hold.endT)/2
      const pick=samples.filter(s=>s.angle!=null&&s.lms).reduce((best,s)=>Math.abs(s.t-mid)<Math.abs(best.t-mid)?s:best)
      seek(pick.t)
      finishReading(pick.t,hold.angle,hold.held,pick.lms as Landmark[],pick.trunk,baseline)
      if (!hold.held) setNote(`No position was held steady for ${HOLD_SECONDS} second, so this is the highest reading. Check the frame, or scrub to the right one and tap "Read this frame".`)
    }catch(e){
      setNote(`The scan stopped: ${e instanceof Error?e.message:String(e)}`)
    }finally{ setBusy(''); setScanPct(0) }
  }

  // Read one frame you picked yourself.
  const readHere=async()=>{
    const v=videoRef.current; if (!v) return
    setNote(''); setSaveMsg(null)
    const model=await ensureModel(); if (!model) return
    setBusy('read')
    try{
      const baseline=await getBaseline(model)
      const t=currentT
      const lms=await readLandmarksAt(v,model,t)
      const a=analyze(lms)
      if (!lms||a.angle==null){ setReading(null); setShown(lms?{lms,angle:null}:null); setNote('No clear reading on this frame. Make sure the joints are visible, or try a nearby frame.'); return }
      finishReading(t,a.angle,false,lms,a.trunk,baseline)
    }catch(e){
      setNote(`Couldn't read this frame: ${e instanceof Error?e.message:String(e)}`)
    }finally{ setBusy('') }
  }

  // ---- drawing ----------------------------------------------------------------------------------
  useEffect(()=>{
    const canvas=canvasRef.current, v=videoRef.current
    if (!canvas||!v) return
    const draw=()=>{
      const dpr=window.devicePixelRatio||1
      const cw=canvas.clientWidth, ch=canvas.clientHeight
      canvas.width=Math.round(cw*dpr); canvas.height=Math.round(ch*dpr)
      const ctx=canvas.getContext('2d'); if (!ctx) return
      ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,cw,ch)
      const vw=v.videoWidth, vh=v.videoHeight
      if (!shown||!vw||!vh) return
      const scale=Math.min(cw/vw,ch/vh), ox=(cw-vw*scale)/2, oy=(ch-vh*scale)/2
      const P=(p:{x:number,y:number})=>({x:ox+p.x*vw*scale,y:oy+p.y*vh*scale})
      const bones=(pts:Record<number,{x:number,y:number}>,color:string,dash:number[],width:number)=>{
        ctx.setLineDash(dash); ctx.strokeStyle=color; ctx.lineWidth=width
        for (const [a,b] of GHOST_BONES){ if (!pts[a]||!pts[b]) continue; const A=P(pts[a]),B=P(pts[b]); ctx.beginPath(); ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y); ctx.stroke() }
      }
      // Last test, dashed, lined up on the same joint.
      const cur=packPose(shown.lms,vw,vh)
      if (showGhost&&prev&&isSavedPose(prev.pose)&&cur){
        const g=ghostPoints(prev.pose,cur,movement.vertex(side))
        if (g) bones(g,C.blue,[6,5],2.5)
      }
      // Today, solid.
      const now:Record<number,{x:number,y:number}>={}
      for (const i of GHOST_POINTS) if (shown.lms[i]) now[i]=shown.lms[i]
      bones(now,C.gold,[],3)
      ctx.setLineDash([])
      for (const i of GHOST_POINTS){ if (!now[i]) continue; const p=P(now[i]); ctx.fillStyle=C.white; ctx.beginPath(); ctx.arc(p.x,p.y,4,0,Math.PI*2); ctx.fill() }
      if (shown.angle!=null){
        const vtx=shown.lms[movement.vertex(side)]
        if (vtx){
          const p=P(vtx), text=`${shown.angle.toFixed(0)}°`
          ctx.font='bold 18px system-ui,-apple-system,sans-serif'
          const tw=ctx.measureText(text).width+14
          const tx=Math.max(2,Math.min(cw-tw-2,p.x+10)), ty=Math.max(2,Math.min(ch-28,p.y-34))
          ctx.fillStyle='rgba(13,17,23,0.9)'; ctx.fillRect(tx,ty,tw,26)
          ctx.strokeStyle=C.gold; ctx.lineWidth=1; ctx.strokeRect(tx,ty,tw,26)
          ctx.fillStyle=C.gold; ctx.textBaseline='middle'; ctx.fillText(text,tx+7,ty+13)
        }
      }
    }
    draw()
    const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(draw):null
    ro?.observe(canvas)
    return ()=>ro?.disconnect()
  },[shown,showGhost,prev,movement,side,src])

  // ---- save -------------------------------------------------------------------------------------
  const save=async()=>{
    if (!reading) return
    setSaving(true); setSaveMsg(null)
    const row={
      pitcher_id:pitcherId,screen_key:screenKey,movement_key:moveKey,side,
      angle_deg:Math.round(reading.angle*10)/10,held:reading.held,
      trunk_shift_deg:reading.shiftDeg!=null?Math.round(reading.shiftDeg*10)/10:null,
      rating,pose:reading.pose,
    }
    const {error}=await supabase.from('mobility_rom_results').insert(row)
    if (error){ setSaving(false); setSaveMsg({ok:false,text:`Couldn't save: ${error.message}. Your reading is still on screen. Try again.`}); return }
    // A chosen rating also becomes today's rating for this screen on the Benchmarks page.
    let ratingNote=''
    if (rating){
      const today=new Date().toISOString().split('T')[0]
      const {data:existing}=await supabase.from('mobility_screens').select('id').eq('pitcher_id',pitcherId).eq('test_date',today).limit(1)
      const {error:rErr}=existing&&existing[0]
        ? await supabase.from('mobility_screens').update({[screenKey]:rating}).eq('id',existing[0].id)
        : await supabase.from('mobility_screens').insert({pitcher_id:pitcherId,test_date:today,[screenKey]:rating})
      ratingNote=rErr?` The angle saved, but the ${measure.label} rating didn't: ${rErr.message}`:` ${measure.label} is now marked ${rating} on your Benchmarks page.`
    }
    await fetchHistory()
    setSaving(false)
    setSaveMsg({ok:true,text:`Saved.${ratingNote}`})
    setReading(null); setRating(null)
  }

  const removeRow=async(r:SavedRow)=>{
    if (!window.confirm(`Delete the ${screenLabel(r.screen_key)} result from ${r.test_date}? This can't be undone.`)) return
    await supabase.from('mobility_rom_results').delete().eq('id',r.id).eq('pitcher_id',pitcherId)
    await fetchHistory()
  }

  const suggested=reading?suggestRating(`${screenKey}.${moveKey}`,reading.angle):null
  const change=reading&&prev?angleChange(reading.angle,prev.angle_deg):null

  return (
    <div style={{color:C.text,fontSize:13}}>
      <div style={{...card,background:'rgba(88,166,255,0.05)',border:'1px solid rgba(88,166,255,0.2)'}}>
        <div style={{fontSize:12,fontWeight:700,color:C.blue,marginBottom:4}}>Mobility range from video</div>
        <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6}}>
          Film a mobility screen, and the tool reads the angle of your end position and shows how it compares with your last test. It is an estimate from one camera angle, so compare it with your own earlier tests, not with other people. Your video stays on this phone.
        </div>
      </div>

      <div style={card}>
        <label style={lbl}>Screen</label>
        <select value={screenKey} onChange={e=>{ const m=findMeasure(e.target.value)!; setScreenKey(m.screenKey); setMoveKey(m.movements[0].key); resetResult() }}
          style={{width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'10px',fontSize:16,color:C.text,marginBottom:10}}>
          {MOBILITY_MEASURES.map(m=><option key={m.screenKey} value={m.screenKey}>{m.label}</option>)}
        </select>
        {measure.movements.length>1&&(
          <div style={{display:'flex',gap:8,marginBottom:10}}>
            {measure.movements.map(m=><button key={m.key} onClick={()=>{ setMoveKey(m.key); resetResult() }} style={{...btn(false,m.key===moveKey),flex:1}}>{m.label}</button>)}
          </div>
        )}
        <div style={{display:'flex',gap:8,marginBottom:10}}>
          {(['left','right'] as Side[]).map(s=><button key={s} onClick={()=>{ setSide(s); resetResult() }} style={{...btn(false,s===side),flex:1}}>{s==='left'?'Left side':'Right side'}</button>)}
        </div>
        <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6}}><b style={{color:C.text}}>How to film:</b> {measure.camera} Film at normal speed, 5 to 15 seconds, and keep the phone still.</div>
        <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6,marginTop:6}}><b style={{color:C.text}}>What the number means:</b> {movement.how}</div>
      </div>

      <div style={card}>
        <input ref={fileRef} type="file" accept="video/*" style={{display:'none'}}
          onChange={e=>{ const f=e.target.files?.[0]; const input=e.target; if (f) loadFile(f).finally(()=>{ input.value='' }) }}/>
        {!src&&<button onClick={()=>fileRef.current?.click()} style={{...btn(true),width:'100%'}}>Choose video</button>}
        {loadErr&&<div style={{color:C.red,fontSize:12,marginTop:8}}>{loadErr}</div>}
        {src&&(
          <>
            <div style={{position:'relative',background:'#000',borderRadius:8,overflow:'hidden'}}>
              <video ref={videoRef} src={src} playsInline muted preload="auto"
                onLoadedMetadata={e=>{ const d=e.currentTarget.duration; if (Number.isFinite(d)) setDuration(d) }}
                onError={()=>setLoadErr("This phone couldn't play that video. Film it again at normal speed.")}
                style={{display:'block',width:'100%',maxHeight:'55dvh',objectFit:'contain'}}/>
              <canvas ref={canvasRef} style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'}}/>
            </div>
            <div style={{display:'flex',alignItems:'center',gap:8,marginTop:10}}>
              <button onClick={()=>seek(currentT-1/30)} style={{...btn(),minWidth:44}} aria-label="Back one frame">◀</button>
              <input type="range" min={0} max={duration||1} step={1/30} value={currentT} onChange={e=>seek(parseFloat(e.target.value))} style={{flex:1,minWidth:0,accentColor:C.gold}}/>
              <button onClick={()=>seek(currentT+1/30)} style={{...btn(),minWidth:44}} aria-label="Forward one frame">▶</button>
            </div>
            <div style={{fontFamily:'monospace',fontSize:11,color:C.textMuted,textAlign:'center',marginTop:4}}>{currentT.toFixed(2)} s of {duration.toFixed(2)} s</div>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginTop:10}}>
              {busy==='scan'
                ? <button onClick={()=>{ cancelRef.current=true }} style={btn()}>Stop ({scanPct}%)</button>
                : <button onClick={scan} disabled={!!busy||!duration} style={{...btn(true),opacity:busy||!duration?0.5:1}}>Find my best hold</button>}
              <button onClick={readHere} disabled={!!busy||!duration} style={{...btn(),opacity:busy||!duration?0.5:1}}>{busy==='read'?'Reading…':'Read this frame'}</button>
            </div>
            <button onClick={()=>{ setSrc(null); setDuration(0); setCurrentT(0); resetResult() }} style={{background:'none',border:'none',color:C.textMuted,fontSize:12,marginTop:8,cursor:'pointer',minHeight:36}}>Choose a different video</button>
          </>
        )}
        {modelState==='loading'&&<div style={{fontSize:12,color:C.gold,marginTop:8}}>Starting the body-tracking model. The first time takes a few seconds…</div>}
        {modelState==='error'&&<div style={{fontSize:12,color:C.red,marginTop:8,lineHeight:1.5}}>The body-tracking model didn&apos;t start on this phone ({modelErr}). Check your connection and try again.</div>}
        {note&&<div style={{fontSize:12,color:C.gold,marginTop:8,lineHeight:1.5}}>{note}</div>}
      </div>

      {reading&&(
        <div style={{...card,border:`1px solid ${C.gold}`}}>
          <div style={{fontSize:11,color:C.textMuted,textTransform:'uppercase',letterSpacing:'0.5px'}}>{measure.label} · {movement.label} · {side==='left'?'left':'right'}</div>
          <div style={{fontFamily:'monospace',fontSize:34,fontWeight:700,color:C.white,lineHeight:1.2,marginTop:4}}>{reading.angle.toFixed(0)}°</div>
          <div style={{fontSize:11,color:C.textMuted,marginTop:2}}>{reading.held?`Held about ${HOLD_SECONDS} second or more at ${reading.t.toFixed(1)} s. An estimate from one camera angle.`:`One frame at ${reading.t.toFixed(1)} s. An estimate from one camera angle.`}</div>

          {change!=null&&prev&&(
            <div style={{marginTop:10,padding:'8px 10px',background:C.bg3,borderRadius:8,fontSize:13}}>
              <b style={{color:change>0?C.teal:change<0?C.red:C.text}}>{change>0?'+':''}{change}°</b>
              <span style={{color:C.textMuted}}> since your last test ({prev.test_date}: {prev.angle_deg.toFixed(0)}°)</span>
              {isSavedPose(prev.pose)&&(
                <button onClick={()=>setShowGhost(g=>!g)} style={{...btn(false,showGhost),marginLeft:8,minHeight:36,padding:'4px 10px',fontSize:12}}>{showGhost?'Hide':'Show'} last test</button>
              )}
            </div>
          )}
          {change==null&&<div style={{marginTop:10,fontSize:12,color:C.textMuted}}>No earlier test of this movement on this side yet. This one becomes the starting point.</div>}

          {reading.shiftDeg!=null&&(
            <div style={{marginTop:10,padding:'8px 10px',borderRadius:8,fontSize:12,lineHeight:1.5,background:reading.flagged?'rgba(232,184,75,0.1)':C.bg3,border:`1px solid ${reading.flagged?C.gold:C.border}`,color:reading.flagged?C.gold:C.textMuted}}>
              {reading.flagged
                ? `Your torso moved about ${reading.shiftDeg.toFixed(0)}° during this reach. Some of the range may be coming from leaning, not the joint. Try again keeping your torso still.`
                : `Your torso stayed within about ${TRUNK_SHIFT_FLAG_DEG}° of where it started (moved ${reading.shiftDeg.toFixed(0)}°).`}
            </div>
          )}

          <div style={{marginTop:12}}>
            <label style={lbl}>How did this screen look? (you choose)</label>
            <div style={{display:'flex',gap:8}}>
              {(['Pass','Limited','Fail'] as Rating[]).map(r=>(
                <button key={r} onClick={()=>setRating(rating===r?null:r)}
                  style={{...btn(false,rating===r),flex:1,borderColor:rating===r?RATING_COLOR[r]:C.border,color:rating===r?RATING_COLOR[r]:C.text,fontWeight:rating===r?700:500}}>{r}</button>
              ))}
            </div>
            <div style={{fontSize:11,color:C.textDim,marginTop:6,lineHeight:1.5}}>
              {suggested?`The angle suggests ${suggested}, but you decide.`:'There are no agreed angle cutoffs yet, so the rating is your call. The angle is saved with it.'}
            </div>
          </div>
          <button onClick={save} disabled={saving} style={{...btn(true),width:'100%',marginTop:12,opacity:saving?0.6:1}}>{saving?'Saving…':'Save this result'}</button>
        </div>
      )}
      {saveMsg&&<div style={{fontSize:13,color:saveMsg.ok?C.teal:C.red,marginBottom:12,lineHeight:1.5}}>{saveMsg.text}</div>}

      {history.length>0&&(
        <div>
          <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:10}}>Mobility range history</div>
          {history.map(r=>(
            <div key={r.id} style={{...card,padding:'10px 12px',marginBottom:8}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}>
                <span style={{fontSize:13,color:C.text,fontWeight:600}}>{screenLabel(r.screen_key)} · {moveLabel(r.screen_key,r.movement_key)}</span>
                <button onClick={()=>removeRow(r)} style={{background:'none',border:'none',color:C.red,fontSize:12,cursor:'pointer',minHeight:36}}>Delete</button>
              </div>
              <div style={{display:'flex',gap:12,flexWrap:'wrap',fontSize:12,marginTop:2}}>
                <span style={{color:C.textMuted}}>{r.test_date} · {r.side}</span>
                <span style={{color:C.gold,fontWeight:700}}>{Math.round(r.angle_deg)}°</span>
                {r.rating&&<span style={{color:RATING_COLOR[r.rating],fontWeight:700}}>{r.rating}</span>}
                {r.trunk_shift_deg!=null&&r.trunk_shift_deg>TRUNK_SHIFT_FLAG_DEG&&<span style={{color:C.gold}}>torso moved {Math.round(r.trunk_shift_deg)}°</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
