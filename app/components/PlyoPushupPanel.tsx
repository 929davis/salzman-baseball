'use client'
import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { parseTime } from '@/lib/cmj'
import RepVideoTool, { type PushupFormFill } from '@/app/components/RepVideoTool'
import { validatePlyoPushupSequence, calcPlyoPushupMetrics, summarizePlyoPushupTest, type PlyoPushupInput } from '@/lib/plyoPushup'
import { estimatePushupForces, predictPushupVelocity, HAND_LOAD_FRACTION, PUSHUP_VELOCITY_MODEL } from '@/lib/pushupVelocity'

const C = {
  bg:'#0d1117',bg2:'#161b22',bg3:'#1c2333',border:'#30363d',
  gold:'#e8b84b',teal:'#39d353',red:'#f85149',blue:'#58a6ff',purple:'#a371f7',
  text:'#e6edf3',textMuted:'#7d8590',textDim:'#484f58',white:'#ffffff',
}

const inp:React.CSSProperties={width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'8px 10px',fontSize:13,color:C.text,outline:'none',marginBottom:10}
const lbl:React.CSSProperties={fontSize:10,color:C.textMuted,fontWeight:600,marginBottom:4,textTransform:'uppercase' as const,letterSpacing:'0.5px',display:'block'}
const card:React.CSSProperties={background:C.bg2,border:`1px solid ${C.border}`,borderRadius:10,padding:14,marginBottom:12}

type RepRow={contactTime:string,bottomTime:string,leaveTime:string}
const BLANK_ROWS:RepRow[]=[{contactTime:'',bottomTime:'',leaveTime:''},{contactTime:'',bottomTime:'',leaveTime:''}]

export default function PlyoPushupPanel({pitcherId}:{pitcherId:string}){
  const supabase=createClient()
  const [history,setHistory]=useState<any[]>([])
  const [loading,setLoading]=useState(true)
  const [date,setDate]=useState(new Date().toISOString().split('T')[0])
  const [fps,setFps]=useState('240')
  const [rows,setRows]=useState<RepRow[]>(BLANK_ROWS)
  const [finalContactTime,setFinalContactTime]=useState('')
  const [stabilizationTime,setStabilizationTime]=useState('')
  const [returnToUprightTime,setReturnToUprightTime]=useState('')
  const [bodyWeightLb,setBodyWeightLb]=useState('')
  const [err,setErr]=useState('')
  const [result,setResult]=useState<{metrics:ReturnType<typeof calcPlyoPushupMetrics>,summary:ReturnType<typeof summarizePlyoPushupTest>,forces:ReturnType<typeof estimatePushupForces>|null,velocity:ReturnType<typeof predictPushupVelocity>|null,weightLb:number|null}|null>(null)
  const [saving,setSaving]=useState(false)
  const [saveErr,setSaveErr]=useState('')
  const [saved,setSaved]=useState(false)

  const fetchHistory=useCallback(async()=>{
    setLoading(true)
    const {data}=await supabase.from('plyo_pushup_assessments').select('*').eq('pitcher_id',pitcherId).order('test_date',{ascending:false})
    setHistory(data||[])
    setLoading(false)
  },[pitcherId])

  useEffect(()=>{fetchHistory()},[fetchHistory])

  // Prefill body weight: the profile's weight if the coach set one, else the most recent CMJ bodyweight.
  useEffect(()=>{
    let cancelled=false
    ;(async()=>{
      const {data:prof}=await supabase.from('profiles').select('weight_lbs').eq('id',pitcherId).maybeSingle()
      let lb=prof?.weight_lbs!=null?Number(prof.weight_lbs):null
      if (lb==null||!(lb>0)){
        const {data:cmj}=await supabase.from('cmj_results').select('bodyweight,weight_unit').eq('pitcher_id',pitcherId).order('test_date',{ascending:false}).limit(1).maybeSingle()
        if (cmj?.bodyweight!=null) lb=cmj.weight_unit==='kg'?Number(cmj.bodyweight)/0.453592:Number(cmj.bodyweight)
      }
      if (!cancelled&&lb!=null&&lb>0) setBodyWeightLb(String(Math.round(lb*10)/10))
    })()
    return ()=>{cancelled=true}
  },[pitcherId])

  const addRow=()=>setRows(r=>[...r,{contactTime:'',bottomTime:'',leaveTime:''}])
  const removeRow=(i:number)=>setRows(r=>r.filter((_,idx)=>idx!==i))
  const updateRow=(i:number,field:keyof RepRow,val:string)=>setRows(r=>r.map((row,idx)=>idx===i?{...row,[field]:val}:row))

  const calculate=()=>{
    setErr('');setResult(null)
    const input:PlyoPushupInput={
      reps:rows.map(r=>({contactTime:parseTime(r.contactTime),bottomTime:r.bottomTime.trim()?parseTime(r.bottomTime):undefined,leaveTime:parseTime(r.leaveTime)})),
      finalContactTime:parseTime(finalContactTime),
      stabilizationTime:stabilizationTime.trim()?parseTime(stabilizationTime):undefined,
      returnToUprightTime:returnToUprightTime.trim()?parseTime(returnToUprightTime):undefined,
    }
    const ordErr=validatePlyoPushupSequence(input)
    if (ordErr){setErr(ordErr);return}
    const metrics=calcPlyoPushupMetrics(input)
    const summary=summarizePlyoPushupTest(metrics,input.stabilizationTime,input.finalContactTime,input.returnToUprightTime)
    // Separate, provisional velocity estimate (lib/pushupVelocity.ts). Needs a body weight and the Bottom marker.
    const wLb=parseFloat(bodyWeightLb)
    const weightLb=wLb>0?wLb:null
    const forces=weightLb!=null?estimatePushupForces(metrics.map(m=>({flightSec:m.flightSec,propulsionDurationSec:m.propulsionDurationSec,loweringDurationSec:m.loweringDurationSec})),weightLb):null
    const velocity=forces?predictPushupVelocity(forces.takeoffNPerLb):null
    setResult({metrics,summary,forces,velocity,weightLb})
  }

  const save=async()=>{
    if (!result)return
    setSaving(true);setSaveErr('')
    const fpsNum=parseFloat(fps)
    const repsJson=rows.map(r=>({contact_frame:Math.round(parseTime(r.contactTime)*fpsNum),bottom_frame:r.bottomTime.trim()?Math.round(parseTime(r.bottomTime)*fpsNum):null,leave_frame:Math.round(parseTime(r.leaveTime)*fpsNum)}))
    const {error}=await supabase.from('plyo_pushup_assessments').insert({
      pitcher_id:pitcherId,test_date:date,fps:parseInt(fps),
      reps:repsJson,
      final_contact_frame:Math.round(parseTime(finalContactTime)*fpsNum),
      stabilization_frame:stabilizationTime.trim()?Math.round(parseTime(stabilizationTime)*fpsNum):null,
      rep_count:result.summary.repCount,
      avg_ground_contact_sec:result.summary.avgGroundContactSec,
      best_ground_contact_sec:result.summary.bestGroundContactSec,
      avg_flight_sec:result.summary.avgFlightSec,
      best_flight_sec:result.summary.bestFlightSec,
      flight_consistency_pct:result.summary.flightConsistencyPct??null,
      stabilization_sec:result.summary.stabilizationSec??null,
      // Only sent when entered, so saves without it keep working before sql/plyo_pushup_return_to_upright.sql is run.
      ...(returnToUprightTime.trim()?{upright_frame:Math.round(parseTime(returnToUprightTime)*fpsNum),return_to_upright_sec:result.summary.returnToUprightSec??null}:{}),
      // Likewise only when an estimate was calculated (needs sql/plyo_pushup_force_estimates.sql).
      ...(result.forces&&result.forces.avgTakeoffForceN!=null?{
        est_body_weight_lb:result.weightLb,est_hand_load_fraction:HAND_LOAD_FRACTION,
        est_avg_takeoff_force_n:result.forces.avgTakeoffForceN,est_avg_landing_force_n:result.forces.avgLandingForceN??null,
        est_velocity_mph:result.velocity&&result.velocity.ok?result.velocity.mph:null,est_model_version:PUSHUP_VELOCITY_MODEL.version,
      }:{}),
    })
    if (error){
      console.error('PlyoPushupPanel: failed to save plyo push-up result',error)
      setSaveErr('Could not save -- check your connection and try again. Your result is still shown above.')
      setSaving(false)
      return
    }
    await fetchHistory()
    setSaving(false);setResult(null);setRows(BLANK_ROWS);setFinalContactTime('');setStabilizationTime('');setReturnToUprightTime('');setDate(new Date().toISOString().split('T')[0])
    setSaved(true);setTimeout(()=>setSaved(false),2000)
  }

  const deleteResult=async(row:any)=>{
    if (!window.confirm(`Delete the plyo push-up test from ${row.test_date}? This cannot be undone.`))return
    await supabase.from('plyo_pushup_assessments').delete().eq('id',row.id)
    await fetchHistory()
  }

  return (
    <div>
      <div style={{...card,background:'rgba(88,166,255,0.05)',border:'1px solid rgba(88,166,255,0.2)'}}>
        <div style={{fontSize:12,fontWeight:700,color:C.blue,marginBottom:4}}>Plyometric Push-Up</div>
        <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6}}>
          Repeated plyo push-ups, hands leaving the ground each rep. Film at 240fps. For each rep, enter the Start Time (hands contact the ground) and the Takeoff Time (hands leave it); optionally enter the Bottom of Loading Phase to split lowering vs. propulsion. Then enter the Landing Time of the final landing and, if you want them, Landing Stabilization and Return to Upright, the same events as the CMJ.
        </div>
      </div>

      <RepVideoTool kind="pushup"
        history={history.filter(r=>r.avg_flight_sec!=null).map(r=>({date:r.test_date,value:r.avg_flight_sec}))}
        onApply={(f:PushupFormFill)=>{
          setFps(f.fps);setRows(f.rows);setFinalContactTime(f.finalContactTime);setStabilizationTime(f.stabilizationTime);setReturnToUprightTime(f.returnToUprightTime)
          setResult(null);setErr('')
          setTimeout(()=>document.getElementById('pushup-form')?.scrollIntoView({behavior:'smooth',block:'start'}),50)
        }}/>

      <div id="pushup-form" style={card}>
        <label style={lbl}>Date</label>
        <input type="date" style={inp} value={date} onChange={e=>setDate(e.target.value)}/>
        <label style={lbl}>FPS</label>
        <select style={inp} value={fps} onChange={e=>setFps(e.target.value)}>
          <option value="240">240 FPS (iPhone)</option><option value="120">120 FPS</option><option value="60">60 FPS</option><option value="480">480 FPS</option><option value="30">30 FPS (Real Time)</option>
        </select>

        <label style={lbl}>Reps</label>
        {rows.map((row,i)=>(
          <div key={i} style={{display:'flex',gap:8,alignItems:'flex-end',marginBottom:8}}>
            <div style={{flex:1}}>
              <div style={{fontSize:9,color:C.textDim,marginBottom:3}}>Rep {i+1} Start Time (hands contact)</div>
              <input type="text" style={{...inp,marginBottom:0}} placeholder="e.g. 0:03.20" value={row.contactTime} onChange={e=>updateRow(i,'contactTime',e.target.value)}/>
            </div>
            <div style={{flex:1}}>
              <div style={{fontSize:9,color:C.textDim,marginBottom:3}}>Rep {i+1} Bottom of Loading Phase (optional)</div>
              <input type="text" style={{...inp,marginBottom:0}} placeholder="e.g. 0:03.20" value={row.bottomTime} onChange={e=>updateRow(i,'bottomTime',e.target.value)}/>
            </div>
            <div style={{flex:1}}>
              <div style={{fontSize:9,color:C.textDim,marginBottom:3}}>Rep {i+1} Takeoff Time (hands leave)</div>
              <input type="text" style={{...inp,marginBottom:0}} placeholder="e.g. 0:03.20" value={row.leaveTime} onChange={e=>updateRow(i,'leaveTime',e.target.value)}/>
            </div>
            {rows.length>1&&<button onClick={()=>removeRow(i)} style={{background:'none',border:'none',color:C.red,fontSize:18,cursor:'pointer',paddingBottom:8}}>×</button>}
          </div>
        ))}
        <button onClick={addRow} style={{background:'none',border:`1px dashed ${C.border}`,borderRadius:6,color:C.textMuted,fontSize:12,padding:'8px',width:'100%',cursor:'pointer',marginBottom:12}}>+ Add Rep</button>

        <label style={lbl}>Landing Time (final landing)</label>
        <input type="text" style={inp} placeholder="e.g. 0:03.20" value={finalContactTime} onChange={e=>setFinalContactTime(e.target.value)}/>
        <label style={lbl}>Landing Stabilization (optional)</label>
        <input type="text" style={inp} placeholder="e.g. 0:03.20" value={stabilizationTime} onChange={e=>setStabilizationTime(e.target.value)}/>
        <label style={lbl}>Return to Upright (optional)</label>
        <input type="text" style={inp} placeholder="e.g. 0:03.20" value={returnToUprightTime} onChange={e=>setReturnToUprightTime(e.target.value)}/>
        <label style={lbl}>Body weight (lb), for the force and velocity estimates</label>
        <input type="number" inputMode="decimal" style={inp} placeholder="e.g. 180" value={bodyWeightLb} onChange={e=>setBodyWeightLb(e.target.value)}/>

        {err&&<div style={{color:C.red,fontSize:13,marginBottom:12,padding:'10px',background:'rgba(248,81,73,0.1)',borderRadius:8}}>{err}</div>}
        <button onClick={calculate} style={{background:C.gold,color:C.bg,border:'none',borderRadius:8,padding:'10px',fontSize:13,fontWeight:700,width:'100%',cursor:'pointer'}}>Calculate</button>
      </div>

      {result&&(
        <div style={{...card,border:'1px solid rgba(163,113,247,0.4)',background:'rgba(163,113,247,0.06)'}}>
          <div style={{fontSize:10,color:C.purple,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:8}}>Video-Derived Results (timing only -- not a force measurement)</div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:12}}>
            <div style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
              <div style={{fontSize:10,color:C.purple,marginBottom:3}}>Reps</div>
              <div style={{fontSize:16,fontWeight:700,color:C.white}}>{result.summary.repCount}</div>
            </div>
            <div style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
              <div style={{fontSize:10,color:C.purple,marginBottom:3}}>Avg Ground Contact</div>
              <div style={{fontSize:16,fontWeight:700,color:C.white}}>{result.summary.avgGroundContactSec.toFixed(3)}s</div>
            </div>
            <div style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
              <div style={{fontSize:10,color:C.purple,marginBottom:3}}>Avg Flight Time</div>
              <div style={{fontSize:16,fontWeight:700,color:C.white}}>{result.summary.avgFlightSec.toFixed(3)}s</div>
            </div>
            <div style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
              <div style={{fontSize:10,color:C.purple,marginBottom:3}}>Best Flight Time</div>
              <div style={{fontSize:16,fontWeight:700,color:C.white}}>{result.summary.bestFlightSec.toFixed(3)}s</div>
            </div>
            {result.summary.flightConsistencyPct!=null&&(
              <div style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
                <div style={{fontSize:10,color:C.purple,marginBottom:3}}>Consistency (CV)</div>
                <div style={{fontSize:16,fontWeight:700,color:C.white}}>{result.summary.flightConsistencyPct.toFixed(1)}%</div>
              </div>
            )}
            {result.summary.stabilizationSec!=null&&(
              <div style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
                <div style={{fontSize:10,color:C.purple,marginBottom:3}}>Landing Stabilization</div>
                <div style={{fontSize:16,fontWeight:700,color:C.white}}>{result.summary.stabilizationSec.toFixed(2)}s</div>
              </div>
            )}
            {result.summary.returnToUprightSec!=null&&(
              <div style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:10}}>
                <div style={{fontSize:10,color:C.purple,marginBottom:3}}>Return to Upright</div>
                <div style={{fontSize:16,fontWeight:700,color:C.white}}>{result.summary.returnToUprightSec.toFixed(2)}s</div>
              </div>
            )}
          </div>
          <div style={{border:`1px dashed ${C.border}`,borderRadius:8,padding:10,marginBottom:12}}>
            <div style={{fontSize:10,color:C.gold,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:6}}>Push-Up Velocity Estimate (provisional, low confidence)</div>
            {result.velocity&&result.velocity.ok?(
              <>
                <div style={{fontSize:20,fontWeight:700,color:C.white}}>{result.velocity.mph.toFixed(0)} mph <span style={{fontSize:12,fontWeight:500,color:C.textMuted}}>(typically within about ±{PUSHUP_VELOCITY_MODEL.typicalErrorMph.toFixed(0)} mph)</span></div>
                <div style={{fontSize:12,color:C.textMuted,marginTop:6,lineHeight:1.6}}>
                  Estimated hand force: takeoff about {Math.round(result.forces?.avgTakeoffForceN??0)} N{result.forces?.avgLandingForceN!=null?`, landing about ${Math.round(result.forces.avgLandingForceN)} N`:''} (averages worked out from timing, not force-plate peaks).
                </div>
              </>
            ):(
              <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6}}>
                {result.weightLb==null?'Enter body weight to get an estimate.'
                  :result.forces?.avgTakeoffForceN==null?'Mark the Bottom of Loading Phase on at least one rep to get an estimate.'
                  :result.velocity&&!result.velocity.ok&&result.velocity.reason==='outside_range'?'This result is outside the range the estimate was built on, so no velocity is shown.'
                  :'No estimate available.'}
              </div>
            )}
            <div style={{fontSize:11,color:C.textDim,marginTop:6,lineHeight:1.5}}>
              Separate from the CMJ estimate, so the two can disagree. Built from Driveline&apos;s public push-up data, where push-up force only weakly tracks pitch speed (r ≈ {PUSHUP_VELOCITY_MODEL.correlation.toFixed(2)}). It does not know age or playing level. Treat it as one rough clue, not a prediction to share.
            </div>
          </div>
          <button onClick={save} disabled={saving} style={{background:C.gold,color:C.bg,border:'none',borderRadius:8,padding:'10px',fontSize:13,fontWeight:700,width:'100%',cursor:'pointer'}}>{saving?'Saving...':'Save to Profile'}</button>
          {saved&&<div style={{textAlign:'center',color:C.teal,fontSize:13,fontWeight:600,marginTop:8}}>✓ Saved!</div>}
          {saveErr&&<div style={{textAlign:'center',color:C.red,fontSize:13,fontWeight:600,marginTop:8,padding:'10px',background:'rgba(248,81,73,0.1)',borderRadius:8}}>{saveErr}</div>}
        </div>
      )}

      {!loading&&history.length>0&&(
        <div>
          <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:10}}>Plyo Push-Up History</div>
          {history.map((row:any)=>(
            <div key={row.id} style={card}>
              <div style={{display:'flex',justifyContent:'space-between',marginBottom:6}}>
                <span style={{fontSize:13,color:C.textMuted}}>{row.test_date}</span>
                <button onClick={()=>deleteResult(row)} style={{background:'none',border:'none',color:C.red,fontSize:12,cursor:'pointer'}}>Delete</button>
              </div>
              <div style={{display:'flex',gap:12,flexWrap:'wrap' as const,fontSize:12}}>
                <span style={{color:C.textMuted}}>{row.rep_count} reps</span>
                <span style={{color:C.purple}}>Avg flight {row.avg_flight_sec.toFixed(3)}s</span>
                <span style={{color:C.gold}}>Best flight {row.best_flight_sec.toFixed(3)}s</span>
                {row.flight_consistency_pct!=null&&<span style={{color:C.teal}}>CV {row.flight_consistency_pct.toFixed(1)}%</span>}
                <span style={{color:C.blue}}>Contact {row.avg_ground_contact_sec.toFixed(3)}s</span>
                {row.stabilization_sec!=null&&<span style={{color:C.textMuted}}>Stabilize {row.stabilization_sec.toFixed(2)}s</span>}
                {row.return_to_upright_sec!=null&&<span style={{color:C.textMuted}}>Upright {row.return_to_upright_sec.toFixed(2)}s</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
