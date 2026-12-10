'use client'

import { useEffect, useState, useRef, Fragment } from 'react'
import { displayOrder, supersetInstruction } from '@/lib/superset'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import PitchingIQTab from '@/app/components/PitchingIQTab'
import AthleticBenchmarks from '@/app/components/AthleticBenchmarks'
import HopTestPanel from '@/app/components/HopTestPanel'
import TestCards, { BackToBenchmarks } from '@/app/components/TestCards'
import DepthJumpPanel from '@/app/components/DepthJumpPanel'
import MobilityTool from '@/app/components/MobilityTool'
import { useExtraTestCards } from '@/app/components/useExtraTestCards'
import PlyoPushupPanel from '@/app/components/PlyoPushupPanel'
import MiniSparkline from '@/app/components/MiniSparkline'
import PitchMechanics2D from '@/app/components/PitchMechanics2D'
import JumpVideoTool, { type CmjFormTimes } from '@/app/components/JumpVideoTool'
import TestVideoLink from '@/app/components/TestVideoLink'
import { useTestVideos } from '@/lib/testVideos'
import { parseTime, calcCMJFn, classifyCMJ, validateCMJTimestamps, jumpHeightInFromFlight } from '@/lib/cmj'
import { CATEGORY_ORDER, CATEGORY_COLORS } from '@/lib/exerciseCategories'
import { intentLabel } from '@/lib/plainLanguage'
import {
  SOMATOTYPE_INFO, SOMATOTYPE_WEIGHT_MULTIPLIER, ISA_INFO, type Somatotype, type IsaClassification,
  HUMERAL_TORSION_INFO, FEMORAL_TORSION_INFO, FOOT_ARCH_INFO, ELBOW_CARRYING_ANGLE_INFO, ELBOW_LAXITY_INFO,
  SHOULDER_LAXITY_INFO, HIP_LAXITY_INFO,
  type HumeralTorsion, type FemoralTorsion, type FootArchType, type ElbowCarryingAngle, type ElbowLaxity,
  type ShoulderLaxity, type HipLaxity,
} from '@/lib/bodyType'
import { BENCHMARKS, benchmarkStatus } from '@/lib/benchmarks'
import { DEFAULT_DRILL_VIDEOS } from '@/lib/drillVideos'

const C = {
  bg:'#0d1117',bg2:'#161b22',bg3:'#1c2333',border:'#30363d',
  gold:'#e8b84b',goldDim:'#a07c28',goldBg:'rgba(232,184,75,0.08)',
  teal:'#39d353',red:'#f85149',blue:'#58a6ff',purple:'#a371f7',
  text:'#e6edf3',textMuted:'#7d8590',textDim:'#484f58',white:'#ffffff',
}

const SORENESS = ['Shoulder','Elbow','Forearm','Wrist','Back','Hip','Knee','Hamstring','Quad','Other']
const READINESS_OPTIONS = [
  {value:'trusts_it',label:'Trusts It'},
  {value:'hesitant',label:'Hesitant'},
  {value:'guarding',label:'Guarding'},
]
const READINESS_COLORS:Record<string,string> = {trusts_it:'#39d353',hesitant:'#e8b84b',guarding:'#f85149'}
// RTT-phase UI removed for a rework — see app/coach/page.tsx for the matching note.
const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
const NEW_CATS = CATEGORY_ORDER
const CAT_COLORS:Record<string,string> = Object.fromEntries(CATEGORY_ORDER.map(k=>[k,CATEGORY_COLORS[k].color]))

const MEAL_TYPES = ['Pre-Training','Post-Training','Recovery Meal','Regular Meal']
const MEAL_TYPE_COLORS:Record<string,string> = {
  'Pre-Training':'#58a6ff','Post-Training':'#39d353','Recovery Meal':'#a371f7','Regular Meal':'#e8b84b'
}
const MEAL_TYPE_GUIDELINES:Record<string,string> = {
  'Pre-Training':'1 hour before training. Easily digestible carbs + moderate protein. Think white rice, fruit, OJ, eggs. Avoid high fat and high fiber.',
  'Post-Training':'Within 30 minutes after training. Protein priority — milk, eggs, shellfish, white fish. Pair with fruit for glycogen replenishment.',
  'Recovery Meal':'2-3 hours after training. Balanced full meal — protein + carbs + saturated fat. Your biggest meal of the day.',
  'Regular Meal':'Hit your macro targets (40% protein / 30% carbs / 30% fat) with pro-metabolic whole foods.',
}

const PRO_METABOLIC_FOODS = ['Eggs','Milk','Fruit','Orange Juice','Shellfish','White Fish','Liver','Coconut Oil','Butter','Bone Broth']

const GI_OPTIONS = [
  {label:'Low (under 55) — most fruits, eggs, milk, fish',value:'low',gi:40,glMult:0.5},
  {label:'Medium (55-70) — white rice, oats, banana',value:'medium',gi:62,glMult:1.0},
  {label:'High (over 70) — white bread, sugary drinks',value:'high',gi:80,glMult:1.5},
]

// CMJ_THRESHOLDS / classifyCMJ now live in lib/cmj.ts (imported above) -- previously duplicated
// byte-for-byte here and in app/coach/page.tsx.

const TIER_COLORS:Record<string,{bg:string,border:string,text:string}> = {
  'Above Average':{bg:'rgba(57,211,83,0.12)',border:'rgba(57,211,83,0.4)',text:'#39d353'},
  'Good':{bg:'rgba(88,166,255,0.12)',border:'rgba(88,166,255,0.4)',text:'#58a6ff'},
  'Developing':{bg:'rgba(232,184,75,0.12)',border:'rgba(232,184,75,0.4)',text:'#e8b84b'},
  'Limited':{bg:'rgba(248,81,73,0.12)',border:'rgba(248,81,73,0.4)',text:'#f85149'},
  'No Data':{bg:'rgba(72,79,88,0.12)',border:'rgba(72,79,88,0.4)',text:'#484f58'},
}

const CLASS_COLORS:Record<string,{bg:string,border:string,text:string,desc:string}> = {
  'Well Developed':{bg:'rgba(57,211,83,0.1)',border:'rgba(57,211,83,0.35)',text:'#39d353',desc:'Your neuromuscular base is solid. Focus is on throwing volume, arm health, and skill development.'},
  'Rate Limiter':{bg:'rgba(88,166,255,0.1)',border:'rgba(88,166,255,0.35)',text:'#58a6ff',desc:'You have strength but your nervous system needs to learn to express it faster. Training focuses on speed-strength work, plyometrics, and lighter loads moved explosively.'},
  'Magnitude Limiter':{bg:'rgba(232,184,75,0.1)',border:'rgba(232,184,75,0.35)',text:'#e8b84b',desc:'Your nervous system fires fast but needs more raw force to work with. Training focuses on building a stronger foundation with heavier compound movements.'},
  'Both Limited':{bg:'rgba(248,81,73,0.1)',border:'rgba(248,81,73,0.35)',text:'#f85149',desc:'Both strength and rate of force development need work. Training starts with building a strength base before adding speed work.'},
  'Developing':{bg:'rgba(163,113,247,0.1)',border:'rgba(163,113,247,0.35)',text:'#a371f7',desc:'Your training profile is still developing. Complete more CMJ tests to get a clearer picture.'},
  'No Data':{bg:'rgba(72,79,88,0.1)',border:'rgba(72,79,88,0.35)',text:'#7d8590',desc:'No CMJ data yet. Complete a CMJ test to see your neuromuscular profile.'},
}

function scoreMeal(protein:number,carbs:number,fat:number,giOption:string,proMetabolicFoods:string[],mealType:string,foodQualityOverride?:number){
  const cal=(protein*4)+(carbs*4)+(fat*9)
  const giOpt=GI_OPTIONS.find(g=>g.value===giOption)||GI_OPTIONS[0]
  const gl=Math.round((giOpt.gi*carbs*giOpt.glMult)/100)
  const glScore=gl<=10?20:gl<=20?12:5
  const proMetabolicBonus=Math.min(10,proMetabolicFoods.length*2)
  const foodQualityScore=Math.min(30,15+proMetabolicBonus+(giOption==='low'?5:0))
  const timingScore=mealType==='Post-Training'?10:mealType==='Pre-Training'?8:mealType==='Recovery Meal'?7:3
  return{cal,gl,gi:giOpt.gi,glScore,foodQualityScore,timingScore}
}

function scoreFuelDay(meals:any[]){
  if (!meals.length) return {total:0,macro:0,quality:0,glycemic:0,timing:0}
  const totP=meals.reduce((s:number,m:any)=>s+(m.estimated_protein||0),0)
  const totC=meals.reduce((s:number,m:any)=>s+(m.estimated_carbs||0),0)
  const totF=meals.reduce((s:number,m:any)=>s+(m.estimated_fat||0),0)
  const totCal=(totP*4)+(totC*4)+(totF*9)
  let macroScore=0
  if (totCal>0){
    const actP=(totP*4/totCal)*100
    const actC=(totC*4/totCal)*100
    const actF=(totF*9/totCal)*100
    const avgDiff=(Math.abs(actP-40)+Math.abs(actC-30)+Math.abs(actF-30))/3
    macroScore=avgDiff<=5?30:avgDiff<=10?20:avgDiff<=15?10:Math.max(0,5-avgDiff)
  }
  const qualityScore=Math.min(30,meals.reduce((s:number,m:any)=>s+(m.food_quality_score||0),0)/meals.length)
  const glycemicScore=Math.min(20,meals.reduce((s:number,m:any)=>s+(m.gl_score||0),0)/meals.length)
  const timingScore=Math.min(20,meals.reduce((s:number,m:any)=>s+(m.timing_score||0),0))
  const total=Math.min(100,Math.round(macroScore+qualityScore+glycemicScore+timingScore))
  return{total,macro:Math.round(macroScore),quality:Math.round(qualityScore),glycemic:Math.round(glycemicScore),timing:Math.round(timingScore)}
}

function scoreColor(score:number){
  if (score>=80) return C.teal
  if (score>=60) return C.gold
  if (score>=40) return '#f97316'
  return C.red
}

const BLANK_MEAL={description:'',protein:'',carbs:'',fat:'',giOption:'low',proMetabolicFoods:[] as string[]}

const FrameInputs=({form,setForm,fields,inp,lbl}:{form:any,setForm:any,fields:{key:string,label:string,placeholder:string,optional?:boolean}[],inp:any,lbl:any})=>(
  <div>
    {fields.map(f=>(
      <div key={f.key}>
        <label style={lbl}>{f.label}{f.optional&&' (optional)'}</label>
        <input type="text" style={inp} placeholder={f.placeholder} value={form[f.key]} onChange={e=>setForm((prev:any)=>({...prev,[f.key]:e.target.value}))}/>
      </div>
    ))}
  </div>
)

export default function PitcherDashboard(){
  const [profile,setProfile]=useState<any>(null)
  const [exerciseVideos,setExerciseVideos]=useState<Record<string,string>>({})
  const [tab,setTab]=useState('overview')
  const [program,setProgram]=useState<any>(null)
  const [logs,setLogs]=useState<any[]>([])
  const [cmjResults,setCmjResults]=useState<any[]>([])
  const [hopResults,setHopResults]=useState<any[]>([])
  const [plyoResults,setPlyoResults]=useState<any[]>([])
  const [foodLogs,setFoodLogs]=useState<any[]>([])
  const [dailyFuelScore,setDailyFuelScore]=useState<any>(null)
  const [weekFuelScores,setWeekFuelScores]=useState<any[]>([])
  const [loading,setLoading]=useState(true)
  const [logForm,setLogForm]=useState({date:new Date().toISOString().split('T')[0],velocity:'',weightLifted:'',sprintTime:'',pitchCount:'',highEffortThrows:'',feeling:7,soreness:[] as string[],readiness:'',notes:''})
  const [logSaved,setLogSaved]=useState(false)
  const [logSaveError,setLogSaveError]=useState('')

  // Food log state
  const [mealType,setMealType]=useState('Regular Meal')
  const [mealForm,setMealForm]=useState<any>(BLANK_MEAL)
  const [mealSaved,setMealSaved]=useState(false)
  const [mealSaveError,setMealSaveError]=useState('')
  const [waterOz,setWaterOz]=useState('')
  const [waterSaved,setWaterSaved]=useState(false)
  const [waterSaveError,setWaterSaveError]=useState('')
  const [showGuidelines,setShowGuidelines]=useState(false)

  // Assessment forms
  const [cmjForm,setCmjForm]=useState({date:new Date().toISOString().split('T')[0],bodyweight:'',weightUnit:'lbs',fps:'240',startTime:'',bottomTime:'',takeoffTime:'',landingTime:'',stabilizationTime:'',uprightTime:'',notes:''})
  const [cmjResult,setCmjResult]=useState<any>(null)
  const [cmjErr,setCmjErr]=useState('')
  const [cmjSaved,setCmjSaved]=useState(false)
  const [cmjSaveError,setCmjSaveError]=useState('')
  // 'benchmarks' is the landing view: the test cards plus the benchmark list. Tapping a card sets this to
  // 'cmj' | 'hop' | 'pushup' to open that test's tool; its Back link returns to 'benchmarks'.
  const [assessTab,setAssessTab]=useState('benchmarks')
  const extraTestCards=useExtraTestCards(profile?.id)

  const today=new Date().toISOString().split('T')[0]
  const router=useRouter()
  const supabase=createClient()
  const {videos:testVideos, saveVideo:saveTestVideo} = useTestVideos()

  useEffect(()=>{
    const init=async()=>{
      const {data:{user}}=await supabase.auth.getUser()
      if (!user){router.push('/auth/login');return}
      const {data:prof,error:profError}=await supabase.from('profiles').select('*').eq('id',user.id).maybeSingle()
      // A failed profile lookup used to be treated identically to "this is actually a coach" --
      // both sent to /coach. Combined with the coach page's equivalent guard, a transient
      // failure here could ping-pong a real pitcher between /pitcher and /coach. Sign out and
      // send to login on a genuine failure; only route to /coach when the role is really coach.
      if (profError) {
        console.error('pitcher dashboard: failed to load profile',profError)
        await supabase.auth.signOut();router.push('/auth/login');return
      }
      if (!prof){router.push('/auth/login');return}
      if (prof.role==='coach'){router.push('/coach');return}
      setProfile(prof)
      // Record that this athlete opened their dashboard (feeds the coach's "Last login" view).
      // Best effort: if sql/athlete_last_seen.sql has not been run yet this just fails quietly and
      // nothing else on the page is affected.
      supabase.from('athlete_last_seen').upsert({pitcher_id:prof.id,last_seen_at:new Date().toISOString()}).then(()=>{},()=>{})
      const sevenDaysAgo=new Date(Date.now()-7*24*60*60*1000).toISOString().split('T')[0]
      const [progRes,logsRes,cmjRes,foodRes,fuelRes,weekFuelRes,videosRes,hopRes,plyoRes]=await Promise.all([
        supabase.from('programs').select('*').eq('pitcher_id',prof.id).order('week_of',{ascending:false}).limit(1),
        supabase.from('session_logs').select('*').eq('pitcher_id',prof.id).order('log_date',{ascending:false}).limit(20),
        supabase.from('cmj_results').select('*').eq('pitcher_id',prof.id).order('test_date',{ascending:false}),
        supabase.from('food_logs').select('*').eq('pitcher_id',prof.id).eq('log_date',today).order('created_at'),
        supabase.from('daily_fuel_scores').select('*').eq('pitcher_id',prof.id).eq('log_date',today).single(),
        supabase.from('daily_fuel_scores').select('*').eq('pitcher_id',prof.id).gte('log_date',sevenDaysAgo).order('log_date'),
        supabase.from('exercise_videos').select('*'),
        supabase.from('hop_test_results').select('*').eq('pitcher_id',prof.id).order('test_date',{ascending:false}),
        supabase.from('plyo_pushup_assessments').select('*').eq('pitcher_id',prof.id).order('test_date',{ascending:false}),
      ])
      setProgram(progRes.data?.[0]||null)
      setLogs(logsRes.data||[])
      setCmjResults(cmjRes.data||[])
      setHopResults(hopRes.data||[])
      setPlyoResults(plyoRes.data||[])
      setFoodLogs(foodRes.data||[])
      setDailyFuelScore(fuelRes.data||null)
      setWeekFuelScores(weekFuelRes.data||[])
      const videoMap: Record<string, string> = { ...DEFAULT_DRILL_VIDEOS }
      ;(videosRes.data || []).forEach((v: any) => { videoMap[v.exercise_id] = v.video_url })
      setExerciseVideos(videoMap)
      setLoading(false)
    }
    init()
  },[])

  const signOut=async()=>{await supabase.auth.signOut();router.push('/auth/login')}

  const submitLog=async()=>{
    if (!profile)return
    setLogSaveError('')
    const {error}=await supabase.from('session_logs').insert({
      pitcher_id:profile.id,log_date:logForm.date,
      velocity:parseFloat(logForm.velocity)||null,weight_lifted:parseFloat(logForm.weightLifted)||null,
      sprint_time:parseFloat(logForm.sprintTime)||null,pitch_count:parseInt(logForm.pitchCount)||null,
      high_effort_throws:parseInt(logForm.highEffortThrows)||null,feeling:logForm.feeling,
      soreness:logForm.soreness,readiness:logForm.readiness||null,notes:logForm.notes||null
    })
    if (error){
      console.error('pitcher dashboard: failed to save session log',error)
      setLogSaveError('Could not save — check your connection and try again. Your entry has not been lost.')
      return
    }
    const {data}=await supabase.from('session_logs').select('*').eq('pitcher_id',profile.id).order('log_date',{ascending:false}).limit(20)
    setLogs(data||[])
    setLogForm({date:new Date().toISOString().split('T')[0],velocity:'',weightLifted:'',sprintTime:'',pitchCount:'',highEffortThrows:'',feeling:7,soreness:[],readiness:'',notes:''})
    setLogSaved(true);setTimeout(()=>setLogSaved(false),2000)
  }


  const toggleSoreness=(a:string)=>setLogForm(f=>({...f,soreness:f.soreness.includes(a)?f.soreness.filter(x=>x!==a):[...f.soreness,a]}))
  const setReadiness=(v:string)=>setLogForm(f=>({...f,readiness:f.readiness===v?'':v}))

  const toggleProMetabolic=(food:string)=>setMealForm((f:any)=>({...f,proMetabolicFoods:f.proMetabolicFoods.includes(food)?f.proMetabolicFoods.filter((x:string)=>x!==food):[...f.proMetabolicFoods,food]}))

  const saveMeal=async()=>{
    if (!mealForm.description.trim()||!profile)return
    setMealSaveError('')
    const p=parseFloat(mealForm.protein)||0
    const c=parseFloat(mealForm.carbs)||0
    const f=parseFloat(mealForm.fat)||0
    const scores=scoreMeal(p,c,f,mealForm.giOption,mealForm.proMetabolicFoods,mealType)
    const {data:meal,error:mealError}=await supabase.from('food_logs').insert({
      pitcher_id:profile.id,log_date:today,meal_type:mealType,
      meal_description:mealForm.description,
      estimated_protein:p,estimated_carbs:c,estimated_fat:f,
      estimated_calories:scores.cal,gi_score:scores.gi,gl_score:scores.gl,
      food_quality_score:scores.foodQualityScore,timing_score:scores.timingScore,
      pro_metabolic_foods:mealForm.proMetabolicFoods,
    }).select().single()
    if (mealError||!meal){
      console.error('pitcher dashboard: failed to save meal',mealError)
      setMealSaveError('Could not save — check your connection and try again. Your entry has not been lost.')
      return
    }
    const newFoodLogs=[...foodLogs,meal]
    setFoodLogs(newFoodLogs)
    const dayScores=scoreFuelDay(newFoodLogs)
    const {error:fuelError}=await supabase.from('daily_fuel_scores').upsert({
      pitcher_id:profile.id,log_date:today,
      macro_score:dayScores.macro,quality_score:dayScores.quality,
      glycemic_score:dayScores.glycemic,timing_score:dayScores.timing,
      total_score:dayScores.total,water_oz:dailyFuelScore?.water_oz||0
    },{onConflict:'pitcher_id,log_date'})
    if (fuelError){
      // The meal itself is safely saved (food_logs write above succeeded) -- only the
      // day's aggregate score failed to update. Don't claim a clean success, but don't
      // discard the meal form either, since re-submitting would create a duplicate meal.
      console.error('pitcher dashboard: meal saved but daily fuel score failed to update',fuelError)
      setMealForm(BLANK_MEAL)
      setMealSaveError("Meal saved, but today's fuel score didn't update — refresh to check it.")
      return
    }
    setDailyFuelScore((prev:any)=>({...prev,...dayScores,total_score:dayScores.total}))
    setWeekFuelScores((prev:any[])=>{
      const others=prev.filter(s=>s.log_date!==today)
      return [...others,{log_date:today,total_score:dayScores.total}].sort((a,b)=>a.log_date.localeCompare(b.log_date))
    })
    setMealForm(BLANK_MEAL)
    setMealSaved(true);setTimeout(()=>setMealSaved(false),2000)
  }

  const saveWater=async()=>{
    if (!waterOz||!profile)return
    setWaterSaveError('')
    const scores=scoreFuelDay(foodLogs)
    const {error}=await supabase.from('daily_fuel_scores').upsert({
      pitcher_id:profile.id,log_date:today,
      macro_score:scores.macro,quality_score:scores.quality,
      glycemic_score:scores.glycemic,timing_score:scores.timing,
      total_score:scores.total,water_oz:parseFloat(waterOz)
    },{onConflict:'pitcher_id,log_date'})
    if (error){
      console.error('pitcher dashboard: failed to save water intake',error)
      setWaterSaveError('Could not save — check your connection and try again.')
      return
    }
    setDailyFuelScore((prev:any)=>({...prev,water_oz:parseFloat(waterOz)}))
    setWaterSaved(true);setTimeout(()=>setWaterSaved(false),2000)
  }

  // Assessment calcs
  const parseOptionalCmjTime=(s:string):number|undefined=>{
    if (!s.trim()) return undefined
    const v=parseTime(s)
    return isNaN(v)?undefined:v
  }
  const calcCMJHandler=()=>{
    setCmjErr('')
    const bw=parseFloat(cmjForm.bodyweight)
    const st=parseTime(cmjForm.startTime),tt=parseTime(cmjForm.takeoffTime),lt=parseTime(cmjForm.landingTime)
    const bt=parseOptionalCmjTime(cmjForm.bottomTime),sbt=parseOptionalCmjTime(cmjForm.stabilizationTime),ut=parseOptionalCmjTime(cmjForm.uprightTime)
    if (!bw||isNaN(st)||isNaN(tt)||isNaN(lt)){setCmjErr('Check your inputs.');return}
    const ordErr=validateCMJTimestamps({startTime:st,bottomTime:bt,takeoffTime:tt,landingTime:lt,stabilizationTime:sbt,uprightTime:ut})
    if (ordErr){setCmjErr(ordErr);return}
    const massKg=cmjForm.weightUnit==='lbs'?bw*0.453592:bw
    setCmjResult(calcCMJFn({startTime:st,bottomTime:bt,takeoffTime:tt,landingTime:lt,stabilizationTime:sbt,uprightTime:ut,massKg}))
  }
  const saveCMJ=async()=>{
    if (!cmjResult||!profile)return
    setCmjSaveError('')
    const bw=parseFloat(cmjForm.bodyweight)
    const massKg=cmjForm.weightUnit==='lbs'?bw*0.453592:bw
    const fps=parseFloat(cmjForm.fps)
    const bt=parseOptionalCmjTime(cmjForm.bottomTime),sbt=parseOptionalCmjTime(cmjForm.stabilizationTime),ut=parseOptionalCmjTime(cmjForm.uprightTime)
    const {error}=await supabase.from('cmj_results').insert({
      pitcher_id:profile.id,test_date:cmjForm.date,bodyweight:bw,weight_unit:cmjForm.weightUnit,
      fps:parseInt(cmjForm.fps),start_frame:Math.round(parseTime(cmjForm.startTime)*fps),
      bottom_frame:bt!=null?Math.round(bt*fps):null,
      takeoff_frame:Math.round(parseTime(cmjForm.takeoffTime)*fps),landing_frame:Math.round(parseTime(cmjForm.landingTime)*fps),
      stabilization_frame:sbt!=null?Math.round(sbt*fps):null,
      upright_frame:ut!=null?Math.round(ut*fps):null,
      flight_time:cmjResult.flightTime,jump_height_in:cmjResult.jumpHeightIn,rsi_mod:cmjResult.rsiMod,
      peak_power_per_kg:cmjResult.peakPowerPerKg,takeoff_velocity:cmjResult.takeoffVelocity,
      explosive_index:cmjResult.explosiveIndex,estimated_velocity:cmjResult.estimatedVelocity,notes:cmjForm.notes||null,
      eccentric_duration_sec:cmjResult.eccentricDurationSec??null,concentric_duration_sec:cmjResult.concentricDurationSec??null,
      landing_stabilization_sec:cmjResult.landingStabilizationSec??null,return_to_upright_sec:cmjResult.returnToUprightSec??null,
      concentric_impulse_ns:cmjResult.concentricImpulseNs??null,
    })
    if (error){
      console.error('pitcher dashboard: failed to save CMJ result',error)
      setCmjSaveError(`Could not save — ${error.message||'check your connection and try again'}${error.code?` (${error.code})`:''}. Your result is still shown above.`)
      return
    }
    const {data}=await supabase.from('cmj_results').select('*').eq('pitcher_id',profile.id).order('test_date',{ascending:false})
    setCmjResults(data||[]);setCmjResult(null)
    setCmjForm({date:new Date().toISOString().split('T')[0],bodyweight:'',weightUnit:'lbs',fps:'240',startTime:'',bottomTime:'',takeoffTime:'',landingTime:'',stabilizationTime:'',uprightTime:'',notes:''})
    setCmjSaved(true);setTimeout(()=>setCmjSaved(false),2000)
  }

  const latestCMJ=cmjResults[0]
  const {classification}=classifyCMJ(latestCMJ)
  const classCol=CLASS_COLORS[classification]||CLASS_COLORS['No Data']
  const todayScores=scoreFuelDay(foodLogs)

  // Live calorie preview
  const p=parseFloat(mealForm.protein)||0
  const c=parseFloat(mealForm.carbs)||0
  const f=parseFloat(mealForm.fat)||0
  const previewCal=Math.round((p*4)+(c*4)+(f*9))

  if (loading)return <div style={{minHeight:'100vh',background:C.bg,display:'flex',alignItems:'center',justifyContent:'center',color:C.textMuted,fontFamily:'system-ui'}}>Loading...</div>

  const inp={width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'12px 14px',fontSize:15,color:C.text,boxSizing:'border-box' as const,outline:'none',marginBottom:4}
  const lbl={fontSize:11,color:C.textMuted,fontWeight:600 as const,marginBottom:6,display:'block',textTransform:'uppercase' as const,letterSpacing:'0.5px',marginTop:14 as const}
  const card={background:C.bg2,border:`1px solid ${C.border}`,borderRadius:12,padding:'16px',marginBottom:12}
  const btn=(v='primary')=>({background:v==='gold'?C.gold:C.bg3,color:v==='gold'?C.bg:C.text,border:`1px solid ${v==='gold'?C.gold:C.border}`,borderRadius:8,padding:'12px 20px',fontSize:14,fontWeight:v==='gold'?700:500 as const,cursor:'pointer',width:'100%',marginTop:8})

  return(
    <div style={{fontFamily:'system-ui,-apple-system,sans-serif',background:C.bg,minHeight:'100vh',color:C.text,maxWidth:tab==='iq'?1100:480,margin:'0 auto',transition:'max-width 0.15s'}}>
      {/* Header */}
      <div style={{background:C.bg2,borderBottom:`1px solid ${C.border}`,padding:'14px 16px',display:'flex',alignItems:'center',justifyContent:'space-between',position:'sticky',top:0,zIndex:10}}>
        <div style={{display:'flex',alignItems:'center',gap:10}}>
          <div style={{width:32,height:32,background:`linear-gradient(135deg,${C.gold},${C.goldDim})`,borderRadius:8,display:'flex',alignItems:'center',justifyContent:'center',fontSize:16}}>⚾</div>
          <div>
            <div style={{fontSize:14,fontWeight:700,color:C.white}}>Salzman Baseball</div>
            <div style={{fontSize:11,color:C.textMuted}}>{profile?.full_name}</div>
          </div>
        </div>
        <div style={{display:'flex',alignItems:'center',gap:12}}>
          {todayScores.total>0&&(
            <div style={{textAlign:'right'}}>
              <div style={{fontSize:9,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Fuel</div>
              <div style={{fontSize:16,fontWeight:700,color:scoreColor(todayScores.total)}}>{todayScores.total}<span style={{fontSize:10,color:C.textDim}}>/100</span></div>
            </div>
          )}
          <button onClick={signOut} style={{background:'transparent',border:'none',color:C.textMuted,fontSize:12,cursor:'pointer'}}>Sign Out</button>
        </div>
      </div>

      {/* Tab bar */}
      <div style={{display:'flex',background:C.bg2,borderBottom:`1px solid ${C.border}`,padding:'0 2px',overflowX:'auto' as const}}>
        {[
          {id:'overview',icon:'📈',label:'Overview'},
          {id:'program',icon:'📋',label:'Program'},
          {id:'food',icon:'🥗',label:'Food'},
          {id:'assess',icon:'🧪',label:'Assess'},
          {id:'log',icon:'📝',label:'Log'},
          {id:'iq',icon:'🎯',label:'Pitching IQ'},
        ].map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)} style={{flex:1,background:'transparent',border:'none',borderBottom:`2px solid ${tab===t.id?C.gold:'transparent'}`,padding:'8px 2px',cursor:'pointer',color:tab===t.id?C.gold:C.textMuted,fontSize:9,fontWeight:tab===t.id?700:400,textTransform:'uppercase' as const,letterSpacing:'0.3px',whiteSpace:'nowrap' as const}}>
            <div style={{fontSize:15,marginBottom:2}}>{t.icon}</div>
            {t.label}
          </button>
        ))}
      </div>

      <div style={{padding:'16px'}}>

        {/* OVERVIEW TAB */}
        {tab==='overview'&&profile&&(()=>{
          const latestCMJ=cmjResults[0]||null
          const latestHop=hopResults[0]||null
          const latestPlyo=plyoResults[0]||null
          const somatotype:Somatotype|null = profile.somatotype||null
          const isa:IsaClassification|null = profile.isa_classification||null
          const structuralProfile:{label:string,value:HumeralTorsion|FemoralTorsion|FootArchType|ElbowCarryingAngle|ElbowLaxity|ShoulderLaxity|HipLaxity|null,info:Record<string,{name:string,color:string,tendency:string}>}[] = [
            {label:'Humeral Torsion — Throwing Arm',value:profile.humeral_torsion_throwing_arm||null,info:HUMERAL_TORSION_INFO},
            {label:'Humeral Torsion — Glove Arm',value:profile.humeral_torsion_glove_arm||null,info:HUMERAL_TORSION_INFO},
            {label:'Shoulder Laxity',value:profile.shoulder_laxity||null,info:SHOULDER_LAXITY_INFO},
            {label:'Femoral Torsion — Trail Leg',value:profile.femoral_torsion_trail_leg||null,info:FEMORAL_TORSION_INFO},
            {label:'Femoral Torsion — Lead Leg',value:profile.femoral_torsion_lead_leg||null,info:FEMORAL_TORSION_INFO},
            {label:'Hip Laxity',value:profile.hip_laxity||null,info:HIP_LAXITY_INFO},
            {label:'Foot Arch Type',value:profile.foot_arch_type||null,info:FOOT_ARCH_INFO},
            {label:'Elbow Carrying Angle',value:profile.elbow_carrying_angle||null,info:ELBOW_CARRYING_ANGLE_INFO},
            {label:'Elbow Laxity',value:profile.elbow_laxity||null,info:ELBOW_LAXITY_INFO},
          ]
          const heightIn:number|null = profile.height_in||null
          const bodyweightLbs:number|null = latestCMJ?.bodyweight!=null
            ? (latestCMJ.weight_unit==='kg'?latestCMJ.bodyweight*2.20462:latestCMJ.bodyweight)
            : null
          const targetLbs = (heightIn&&somatotype)?heightIn*SOMATOTYPE_WEIGHT_MULTIPLIER[somatotype]:null
          const floorLbs = heightIn?heightIn*SOMATOTYPE_WEIGHT_MULTIPLIER.ectomorph:null
          const deltaLbs = (targetLbs!=null&&bodyweightLbs!=null)?bodyweightLbs-targetLbs:null
          const plyoFlightProxyIn = latestPlyo?.avg_flight_sec!=null?jumpHeightInFromFlight(latestPlyo.avg_flight_sec):null

          const benchRow=(key:string,value:number|null|undefined)=>{
            const def=BENCHMARKS.find(b=>b.key===key)!
            const status=benchmarkStatus(def,value)
            return (
              <div key={key} style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',padding:'8px 0',borderBottom:`1px solid ${C.border}`}}>
                <span style={{fontSize:12,color:C.textMuted}}>{def.label}</span>
                <span style={{fontSize:13,fontWeight:700,color:status?status.color:C.textDim}}>
                  {value!=null?`${Number(value).toFixed(def.unit==='in'?1:2)}${def.unit}`:'No data'}
                  {status&&<span style={{fontWeight:400,fontSize:11,marginLeft:6}}>· {status.label}</span>}
                </span>
              </div>
            )
          }

          return (
          <div>
            {/* 1. Predictive velocity estimate */}
            <div style={{...card,textAlign:'center',border:'1px solid rgba(163,113,247,0.4)',background:'rgba(163,113,247,0.06)'}}>
              <div style={{fontSize:11,color:C.purple,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:8}}>Predictive Velocity Estimate</div>
              {latestCMJ?.estimated_velocity!=null?(
                <>
                  <div style={{fontSize:48,fontWeight:700,color:C.white,letterSpacing:'-2px',marginBottom:4}}>{latestCMJ.estimated_velocity.toFixed(1)}<span style={{fontSize:16,color:C.textMuted,fontWeight:400}}> MPH</span></div>
                  <div style={{fontSize:11,color:C.textMuted}}>estimated ceiling from your tests — exceeded only ~{latestCMJ.estimated_velocity_exceedance_pct||5}% of the time</div>
                </>
              ):<div style={{fontSize:13,color:C.textDim,padding:'10px 0'}}>No CMJ test yet — complete one in Assess to see this.</div>}
            </div>

            {/* 2. Somatotype / ISA classification */}
            <div style={card}>
              <div style={{fontSize:11,color:C.gold,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:10}}>Body Type & Structure</div>
              {somatotype?(
                <div style={{marginBottom:12,paddingLeft:10,borderLeft:`3px solid ${SOMATOTYPE_INFO[somatotype].color}`}}>
                  <div style={{fontSize:13,fontWeight:700,color:SOMATOTYPE_INFO[somatotype].color,marginBottom:3}}>{SOMATOTYPE_INFO[somatotype].name}</div>
                  <div style={{fontSize:12,color:C.text,lineHeight:1.6,marginBottom:4}}>{SOMATOTYPE_INFO[somatotype].tendency}</div>
                  <div style={{fontSize:11,color:C.textMuted,lineHeight:1.5,fontStyle:'italic'}}>{SOMATOTYPE_INFO[somatotype].note}</div>
                </div>
              ):<div style={{fontSize:12,color:C.textDim,marginBottom:12}}>Somatotype not set yet — ask your coach to classify this.</div>}
              {isa?(
                <div style={{paddingLeft:10,borderLeft:`3px solid ${ISA_INFO[isa].color}`}}>
                  <div style={{fontSize:13,fontWeight:700,color:ISA_INFO[isa].color,marginBottom:3}}>{ISA_INFO[isa].name}</div>
                  <div style={{fontSize:12,color:C.text,lineHeight:1.6}}>{ISA_INFO[isa].tendency}</div>
                </div>
              ):<div style={{fontSize:12,color:C.textDim}}>ISA classification not set yet — this needs a coach/PT to feel the lower rib margins or review a photo.</div>}
            </div>

            {/* 2b. Structural Profile — humeral/femoral torsion, foot arch, elbow structure */}
            <div style={card}>
              <div style={{fontSize:11,color:C.gold,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:4}}>Structural Profile</div>
              <div style={{fontSize:10,color:C.textDim,marginBottom:10}}>Fixed by bone growth, not trainable — these describe a starting lean, same as body type above.</div>
              {structuralProfile.map(s=>(
                <div key={s.label} style={{marginBottom:10,paddingLeft:10,borderLeft:`3px solid ${s.value?s.info[s.value].color:C.border}`}}>
                  <div style={{fontSize:11,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.4px',marginBottom:2}}>{s.label}</div>
                  {s.value?(
                    <>
                      <div style={{fontSize:12,fontWeight:700,color:s.info[s.value].color,marginBottom:2}}>{s.info[s.value].name}</div>
                      <div style={{fontSize:12,color:C.text,lineHeight:1.6}}>{s.info[s.value].tendency}</div>
                    </>
                  ):<div style={{fontSize:12,color:C.textDim}}>Not set yet — ask your coach to classify this.</div>}
                </div>
              ))}
            </div>

            {/* 3. Bodyweight vs. height-to-weight target by body type */}
            <div style={card}>
              <div style={{fontSize:11,color:C.gold,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:10}}>Bodyweight vs. Height</div>
              {heightIn&&bodyweightLbs!=null?(
                <>
                  <div style={{display:'flex',alignItems:'baseline',gap:10,marginBottom:6}}>
                    <div style={{fontSize:32,fontWeight:700,color:C.white}}>{bodyweightLbs.toFixed(0)}<span style={{fontSize:14,color:C.textMuted,fontWeight:400}}> lbs</span></div>
                    {targetLbs!=null&&(
                      <div style={{fontSize:12,fontWeight:700,color:deltaLbs!>=0?C.teal:C.gold}}>{deltaLbs!>=0?'+':''}{deltaLbs!.toFixed(0)}lbs vs. {somatotype} target</div>
                    )}
                  </div>
                  {targetLbs!=null?(
                    <div style={{fontSize:11,color:C.textMuted,lineHeight:1.5}}>Target for a {somatotype} at {heightIn}in: {targetLbs.toFixed(0)}lbs (height × {SOMATOTYPE_WEIGHT_MULTIPLIER[somatotype as Somatotype]}). Built from real height/weight of MLB pitchers sorted by build — same height, different target depending on type.</div>
                  ):(
                    <div style={{fontSize:11,color:C.textMuted,lineHeight:1.5}}>No somatotype set yet, so no type-specific target — for reference, the lean-end floor at {heightIn}in is {floorLbs!.toFixed(0)}lbs (height × 2.5).</div>
                  )}
                </>
              ):<div style={{fontSize:12,color:C.textDim}}>{heightIn?'Log a CMJ test to capture bodyweight.':'Height not set yet — ask your coach to add it.'}</div>}
            </div>

            {/* 4. Benchmarks: percentile vs. standards (CMJ, Hop Test, Plyo Push-Up) */}
            <div style={card}>
              <div style={{fontSize:11,color:C.gold,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:10}}>Benchmarks vs. Standards</div>
              {benchRow('cmj_jump_height_in',latestCMJ?.jump_height_in)}
              {benchRow('cmj_peak_power_per_kg',latestCMJ?.peak_power_per_kg)}
              {benchRow('hop_jump_height_in',latestHop?.avg_jump_height_in)}
              {benchRow('hop_rsi',latestHop?.avg_rsi)}
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',padding:'8px 0'}}>
                <span style={{fontSize:12,color:C.textMuted}}>Plyo Push-Up (flight-time proxy)</span>
                <span style={{fontSize:13,fontWeight:700,color:C.textDim}}>{plyoFlightProxyIn!=null?`${plyoFlightProxyIn.toFixed(1)}in`:'No data'}</span>
              </div>
              {plyoFlightProxyIn!=null&&<div style={{fontSize:10,color:C.textDim,marginTop:-4}}>Estimated from flight time, not a force-plate measurement — a rough proxy, not a validated percentile.</div>}
            </div>
          </div>
          )
        })()}

        {/* PROGRAM TAB */}
        {tab==='program'&&(
          <div>
            <div style={{fontSize:18,fontWeight:700,color:C.white,marginBottom:4}}>My Program</div>
            <div style={{fontSize:12,color:C.textMuted,marginBottom:16}}>Week of {program?.week_of||'—'}</div>
            {latestCMJ&&(
              <div style={{...card,background:classCol.bg,border:`1px solid ${classCol.border}`,marginBottom:16}}>
                <div style={{fontSize:10,color:classCol.text,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:4}}>Your Training Profile</div>
                <div style={{fontSize:16,fontWeight:700,color:classCol.text,marginBottom:6}}>{classification}</div>
                <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6}}>{classCol.desc}</div>
                {latestCMJ&&<div style={{fontSize:10,color:C.textDim,marginTop:8}}>For reference, the real-world median across 1,934 CMJ tests (college & pro) is 15.7in jump height and 55.4 W/kg power-to-bodyweight.</div>}
              </div>
            )}
            {!program&&<div style={{...card,textAlign:'center',color:C.textMuted,padding:'32px 16px'}}>No program yet.</div>}
            {program&&(()=>{
              const structured=program.structured_days||{}
              return DAYS.map((day)=>{
                const dayCats=NEW_CATS.filter(cat=>{
                  const key=`${day}___${cat}`
                  return (structured[key]||[]).length>0||(program.days?.[key])
                })
                if (!dayCats.length) return(
                  <div key={day} style={{...card,opacity:0.5}}>
                    <div style={{fontSize:12,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const}}>{day}</div>
                    <div style={{fontSize:13,color:C.textDim,marginTop:4}}>Rest</div>
                  </div>
                )
                return(
                  <div key={day} style={card}>
                    <div style={{fontSize:13,fontWeight:700,color:C.gold,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:10}}>{day}</div>
                    {NEW_CATS.map(cat=>{
                      const key=`${day}___${cat}`
                      const exercises=structured[key]||[]
                      const note=program.days?.[key]||''
                      if (!exercises.length&&!note)return null
                      const catCol=CAT_COLORS[cat]||C.textMuted
                      return(
                        <div key={cat} style={{marginBottom:10}}>
                          <div style={{fontSize:10,color:catCol,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:6,display:'flex',alignItems:'center',gap:8}}>
                            <span>{cat}</span>
                          </div>
                          {displayOrder<any>(exercises).map(({item:ex,idx:i,label:ssLabel,group:ssGroup,groupStart:ssStart})=>{
                            // Throwing slots are written as a count + intent code (e.g. "35 @
                            // I4"), not sets/reps -- plain language only here, never the raw
                            // code (I1-I5, gate codes, equipment tiers never reach this page at
                            // all: see lib/plainLanguage.ts).
                            const prescription=ex.count!=null
                              ?`${ex.count} throws${ex.intent_level?` — ${intentLabel(ex.intent_level).plain}`:''}`
                              :`${ex.sets}×${ex.reps}${ex.load?` @ ${ex.load}%`:''}`
                            return (
                            <Fragment key={i}>
                            {ssStart&&(
                              <div style={{margin:'10px 0 6px'}}>
                                <div style={{fontSize:11,fontWeight:800,color:C.gold,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Superset {ssGroup}</div>
                                <div style={{fontSize:11,color:C.textMuted,marginTop:1}}>{supersetInstruction(displayOrder(exercises).filter(e=>e.group===ssGroup))}</div>
                              </div>
                            )}
                            <div style={{padding:'8px 10px',background:C.bg3,borderRadius:8,marginBottom:6,borderLeft:`3px solid ${ssGroup?C.gold:catCol}`}}>
                              <div style={{fontSize:13,fontWeight:600,color:C.white,marginBottom:2}}>{ssLabel&&<span style={{color:C.gold,fontWeight:800,marginRight:6}}>{ssLabel}</span>}{ex.name}</div>
                              <div style={{fontSize:12,color:catCol,fontWeight:600}}>{prescription}</div>
                              {ex.description&&<div style={{fontSize:11,color:C.textDim,marginTop:3,lineHeight:1.5}}>{ex.description}</div>}
                              {ex.notes&&<div style={{fontSize:11,color:C.textMuted,marginTop:2,fontStyle:'italic'}}>{"Coach's note: "}{ex.notes}</div>}
                              {exerciseVideos[ex.id]&&<a href={exerciseVideos[ex.id]} target="_blank" rel="noopener noreferrer" style={{fontSize:11,color:C.blue,marginTop:4,display:'inline-block',textDecoration:'none'}}>▶ Watch Video</a>}
                            </div>
                            </Fragment>
                            )
                          })}
                          {note&&<div style={{fontSize:12,color:C.textMuted,fontStyle:'italic',padding:'6px 10px',background:C.bg3,borderRadius:6}}>{note}</div>}
                        </div>
                      )
                    })}
                  </div>
                )
              })
            })()}
          </div>
        )}

        {/* FOOD TAB */}
        {tab==='food'&&(
          <div>
            <div style={{fontSize:18,fontWeight:700,color:C.white,marginBottom:4}}>Food Log</div>
            <div style={{fontSize:12,color:C.textMuted,marginBottom:16}}>{new Date().toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})}</div>

            {/* Daily Fuel Score */}
            <div style={{...card,textAlign:'center',background:todayScores.total>0?`rgba(${todayScores.total>=80?'57,211,83':todayScores.total>=60?'232,184,75':todayScores.total>=40?'249,115,22':'248,81,73'},0.08)`:'rgba(72,79,88,0.06)',border:`1px solid ${todayScores.total>0?scoreColor(todayScores.total)+'40':C.border}`,marginBottom:16}}>
              <div style={{fontSize:10,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:8}}>Today's Fuel Score</div>
              <div style={{fontSize:56,fontWeight:700,color:todayScores.total>0?scoreColor(todayScores.total):C.textDim,letterSpacing:'-2px',marginBottom:8}}>
                {todayScores.total>0?todayScores.total:'—'}<span style={{fontSize:16,color:C.textMuted,fontWeight:400}}>/100</span>
              </div>
              {todayScores.total>0&&(
                <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:6,marginTop:8}}>
                  {[{l:'Macros',v:todayScores.macro,max:30},{l:'Quality',v:todayScores.quality,max:30},{l:'Glycemic',v:todayScores.glycemic,max:20},{l:'Timing',v:todayScores.timing,max:20}].map(s=>(
                    <div key={s.l} style={{background:'rgba(0,0,0,0.2)',borderRadius:6,padding:'6px 4px'}}>
                      <div style={{fontSize:9,color:C.textMuted,marginBottom:2}}>{s.l}</div>
                      <div style={{fontSize:13,fontWeight:700,color:C.white}}>{s.v}<span style={{fontSize:9,color:C.textDim}}>/{s.max}</span></div>
                    </div>
                  ))}
                </div>
              )}
              {todayScores.total===0&&<div style={{fontSize:12,color:C.textDim}}>Log your first meal to see your score</div>}
              {weekFuelScores.length>1&&(
                <div style={{marginTop:16,paddingTop:16,borderTop:`1px solid ${C.border}`,textAlign:'left' as const}}>
                  <div style={{fontSize:10,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:8}}>7-Day Fuel Trend</div>
                  <div style={{display:'flex',gap:4,alignItems:'flex-end',height:48}}>
                    {weekFuelScores.map((s:any,i:number)=>{
                      const score=s.total_score||0
                      const height=Math.max(4,Math.round((score/100)*44))
                      return(
                        <div key={i} style={{flex:1,display:'flex',flexDirection:'column' as const,alignItems:'center',gap:2}}>
                          <div style={{width:'100%',height,background:scoreColor(score),borderRadius:2,minHeight:4}}/>
                          <div style={{fontSize:8,color:C.textDim}}>{score}</div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Water */}
            <div style={{...card,marginBottom:16}}>
              <div style={{fontSize:11,color:C.blue,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:10}}>💧 Water Intake</div>
              <div style={{display:'flex',gap:8,alignItems:'center'}}>
                <input type="text" inputMode="numeric" pattern="[0-9]*" style={{...inp,flex:1,marginBottom:0}} placeholder="oz today (target: 80-100)" value={waterOz} onChange={e=>setWaterOz(e.target.value)}/>
                <button onClick={saveWater} style={{background:C.blue,color:C.bg,border:'none',borderRadius:8,padding:'12px 16px',fontSize:13,fontWeight:700,cursor:'pointer',flexShrink:0}}>Save</button>
              </div>
              {waterSaved&&<div style={{fontSize:12,color:C.teal,marginTop:6}}>✓ Water logged</div>}
              {waterSaveError&&<div style={{fontSize:12,color:C.red,marginTop:6,padding:'8px 10px',background:'rgba(248,81,73,0.1)',borderRadius:8}}>{waterSaveError}</div>}
              {dailyFuelScore?.water_oz>0&&<div style={{fontSize:12,color:C.textMuted,marginTop:6}}>Today: {dailyFuelScore.water_oz} oz</div>}
            </div>

            {/* Meal timing guidelines toggle */}
            <button onClick={()=>setShowGuidelines(!showGuidelines)} style={{...card,width:'100%',textAlign:'left',cursor:'pointer',background:'rgba(232,184,75,0.04)',border:'1px solid rgba(232,184,75,0.2)',marginBottom:16,display:'flex',justifyContent:'space-between',alignItems:'center'} as any}>
              <span style={{fontSize:11,color:C.gold,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px'}}>Meal Timing Guidelines</span>
              <span style={{color:C.gold,fontSize:14}}>{showGuidelines?'▲':'▼'}</span>
            </button>
            {showGuidelines&&(
              <div style={{...card,marginTop:-8,marginBottom:16,background:'rgba(232,184,75,0.04)',border:'1px solid rgba(232,184,75,0.2)'}}>
                {Object.entries(MEAL_TYPE_GUIDELINES).map(([type,guide])=>(
                  <div key={type} style={{marginBottom:10,paddingBottom:10,borderBottom:`1px solid ${C.border}`}}>
                    <div style={{fontSize:11,fontWeight:700,color:MEAL_TYPE_COLORS[type],marginBottom:2}}>{type}</div>
                    <div style={{fontSize:11,color:C.textMuted,lineHeight:1.5}}>{guide}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Log a meal */}
            <div style={card}>
              <div style={{fontSize:13,fontWeight:700,color:C.white,marginBottom:12}}>Log a Meal</div>

              {/* Meal type */}
              <div style={{marginBottom:12}}>
                <div style={{fontSize:11,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:8}}>Meal Type</div>
                <div style={{display:'flex',gap:6,flexWrap:'wrap' as const}}>
                  {MEAL_TYPES.map(t=>(
                    <button key={t} onClick={()=>setMealType(t)} style={{background:mealType===t?`${MEAL_TYPE_COLORS[t]}20`:'transparent',color:mealType===t?MEAL_TYPE_COLORS[t]:C.textMuted,border:`1px solid ${mealType===t?MEAL_TYPE_COLORS[t]:C.border}`,borderRadius:8,padding:'6px 10px',fontSize:11,fontWeight:mealType===t?700:400,cursor:'pointer'}}>{t}</button>
                  ))}
                </div>
              </div>

              {/* Description */}
              <label style={lbl}>What did you eat?</label>
              <textarea style={{...inp,minHeight:60,resize:'vertical' as const}} placeholder="e.g. 3 scrambled eggs, white rice, orange juice" value={mealForm.description} onChange={e=>setMealForm((f:any)=>({...f,description:e.target.value}))}/>

              {/* Macros */}
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:8,marginTop:8}}>
                {[{key:'protein',label:'Protein (g)',color:C.teal},{key:'carbs',label:'Carbs (g)',color:C.blue},{key:'fat',label:'Fat (g)',color:C.gold}].map(f=>(
                  <div key={f.key}>
                    <label style={{...lbl,color:f.color,marginTop:8}}>{f.label}</label>
                    <input type="text" inputMode="numeric" pattern="[0-9]*" style={{...inp,marginBottom:0}} placeholder="0" value={mealForm[f.key]} onChange={e=>setMealForm((prev:any)=>({...prev,[f.key]:e.target.value}))}/>
                  </div>
                ))}
              </div>

              {/* Calorie preview */}
              {previewCal>0&&(
                <div style={{textAlign:'center',padding:'8px',marginTop:8,background:'rgba(0,0,0,0.2)',borderRadius:6,fontSize:13,color:C.gold,fontWeight:700}}>
                  {previewCal} calories
                </div>
              )}

              {/* GI */}
              <label style={lbl}>Glycemic Index of this meal</label>
              <select style={inp} value={mealForm.giOption} onChange={e=>setMealForm((f:any)=>({...f,giOption:e.target.value}))}>
                {GI_OPTIONS.map(g=><option key={g.value} value={g.value}>{g.label}</option>)}
              </select>

              {/* Pro-metabolic foods */}
              <div style={{marginTop:12,marginBottom:8}}>
                <div style={{fontSize:11,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:8}}>Pro-Metabolic Foods in this meal</div>
                <div style={{display:'flex',flexWrap:'wrap' as const,gap:6}}>
                  {PRO_METABOLIC_FOODS.map(food=>(
                    <button key={food} onClick={()=>toggleProMetabolic(food)} style={{background:mealForm.proMetabolicFoods.includes(food)?'rgba(57,211,83,0.15)':'transparent',color:mealForm.proMetabolicFoods.includes(food)?C.teal:C.textMuted,border:`1px solid ${mealForm.proMetabolicFoods.includes(food)?C.teal:C.border}`,borderRadius:20,padding:'5px 10px',fontSize:11,cursor:'pointer'}}>{food}</button>
                  ))}
                </div>
              </div>

              <button style={btn('gold')} onClick={saveMeal} disabled={!mealForm.description.trim()}>Save Meal</button>
              {mealSaved&&<div style={{textAlign:'center',color:C.teal,fontSize:13,fontWeight:600,marginTop:8}}>✓ Meal saved!</div>}
              {mealSaveError&&<div style={{textAlign:'center',color:C.red,fontSize:13,fontWeight:600,marginTop:8,padding:'10px',background:'rgba(248,81,73,0.1)',borderRadius:8}}>{mealSaveError}</div>}
            </div>

            {/* Today's meals */}
            {foodLogs.length>0&&(
              <div>
                <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:10}}>Today's Meals</div>
                {foodLogs.map((meal:any,i:number)=>{
                  const mealCol=MEAL_TYPE_COLORS[meal.meal_type]||C.textMuted
                  return(
                    <div key={i} style={{...card,borderLeft:`3px solid ${mealCol}`}}>
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:6}}>
                        <div style={{flex:1,minWidth:0}}>
                          <span style={{fontSize:10,color:mealCol,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>{meal.meal_type}</span>
                          <div style={{fontSize:13,color:C.white,fontWeight:600,marginTop:2,lineHeight:1.4}}>{meal.meal_description}</div>
                        </div>
                        <div style={{textAlign:'right',flexShrink:0,marginLeft:8}}>
                          <div style={{fontSize:14,fontWeight:700,color:C.gold}}>{Math.round(meal.estimated_calories)} cal</div>
                        </div>
                      </div>
                      <div style={{display:'flex',gap:10,flexWrap:'wrap' as const,marginBottom:4}}>
                        <span style={{fontSize:11,color:C.teal}}>P: {meal.estimated_protein}g</span>
                        <span style={{fontSize:11,color:C.blue}}>C: {meal.estimated_carbs}g</span>
                        <span style={{fontSize:11,color:C.gold}}>F: {meal.estimated_fat}g</span>
                        <span style={{fontSize:11,color:C.textMuted}}>GI: {meal.gi_score} · GL: {meal.gl_score}</span>
                      </div>
                      {meal.pro_metabolic_foods?.length>0&&(
                        <div style={{fontSize:10,color:C.teal}}>✓ {meal.pro_metabolic_foods.join(', ')}</div>
                      )}
                    </div>
                  )
                })}

                {/* Daily totals */}
                <div style={{...card,background:'rgba(232,184,75,0.06)',border:'1px solid rgba(232,184,75,0.2)'}}>
                  <div style={{fontSize:11,color:C.gold,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:8}}>Daily Totals</div>
                  <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:8}}>
                    {[
                      {l:'Calories',v:Math.round(foodLogs.reduce((s:number,m:any)=>s+m.estimated_calories,0))},
                      {l:'Protein',v:`${Math.round(foodLogs.reduce((s:number,m:any)=>s+m.estimated_protein,0))}g`},
                      {l:'Carbs',v:`${Math.round(foodLogs.reduce((s:number,m:any)=>s+m.estimated_carbs,0))}g`},
                      {l:'Fat',v:`${Math.round(foodLogs.reduce((s:number,m:any)=>s+m.estimated_fat,0))}g`},
                    ].map(s=>(
                      <div key={s.l} style={{textAlign:'center',padding:'8px',background:'rgba(0,0,0,0.2)',borderRadius:6}}>
                        <div style={{fontSize:9,color:C.textMuted,marginBottom:2}}>{s.l}</div>
                        <div style={{fontSize:14,fontWeight:700,color:C.white}}>{s.v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ASSESS TAB */}
        {tab==='assess'&&(
          <div>
            <div style={{fontSize:18,fontWeight:700,color:C.white,marginBottom:4}}>Assessments</div>
            <div style={{fontSize:12,color:C.textMuted,marginBottom:16}}>Film at 240 FPS · Open in Photos · Edit · Scrub to find timestamps</div>
            <div style={{display:'flex',gap:6,marginBottom:16,overflowX:'auto' as const,paddingBottom:4}}>
              {[{id:'benchmarks',label:'Benchmarks & Tests'},{id:'mechanics',label:'Mechanics'}].map(t=>{
                // Inside a test's tool (CMJ, Hop, Plyo) the Benchmarks button stays lit: it is the parent.
                const active=assessTab===t.id||(t.id==='benchmarks'&&['cmj','hop','pushup','depth','mobility'].includes(assessTab))
                return (
                  <button key={t.id} onClick={()=>setAssessTab(t.id)} style={{background:active?C.gold:C.bg3,color:active?C.bg:C.textMuted,border:`1px solid ${active?C.gold:C.border}`,borderRadius:8,padding:'8px 14px',fontSize:12,fontWeight:active?700:400,cursor:'pointer',whiteSpace:'nowrap' as const,flexShrink:0}}>{t.label}</button>
                )
              })}
            </div>

            {assessTab==='cmj'&&(
              <div>
                <BackToBenchmarks onClick={()=>setAssessTab('benchmarks')}/>
                <div style={{...card,background:'rgba(88,166,255,0.05)',border:'1px solid rgba(88,166,255,0.2)',marginBottom:12}}>
                  <div style={{fontSize:12,fontWeight:700,color:C.blue,marginBottom:4}}>Countermovement Jump (CMJ)</div>
                  <div style={{fontSize:12,color:C.textMuted,lineHeight:1.6,marginBottom:6}}>Squat down then jump as high as possible. Film at 240fps and record the timestamps below.</div>
                  <TestVideoLink testKey="cmj" videos={testVideos} onSave={saveTestVideo}/>
                </div>
                <JumpVideoTool history={cmjResults.filter(r=>r.jump_height_in!=null).map(r=>({date:r.test_date,heightIn:r.jump_height_in}))} onApply={(t:CmjFormTimes)=>{
                  setCmjForm(f=>({...f,...t}));setCmjResult(null);setCmjErr('')
                  setTimeout(()=>document.getElementById('cmj-form')?.scrollIntoView({behavior:'smooth',block:'start'}),50)
                }}/>
                <div id="cmj-form" style={{...card,marginTop:12}}>
                  <label style={lbl}>Date</label>
                  <input type="date" style={inp} value={cmjForm.date} onChange={e=>setCmjForm(f=>({...f,date:e.target.value}))}/>
                  <label style={lbl}>Body Weight</label>
                  <div style={{display:'flex',gap:8}}>
                    <input type="text" inputMode="numeric" pattern="[0-9]*" style={{...inp,flex:1}} placeholder="e.g. 195" value={cmjForm.bodyweight} onChange={e=>setCmjForm(f=>({...f,bodyweight:e.target.value}))}/>
                    <select style={{...inp,width:80}} value={cmjForm.weightUnit} onChange={e=>setCmjForm(f=>({...f,weightUnit:e.target.value}))}><option value="lbs">lbs</option><option value="kg">kg</option></select>
                  </div>
                  <label style={lbl}>FPS</label>
                  <select style={inp} value={cmjForm.fps} onChange={e=>setCmjForm(f=>({...f,fps:e.target.value}))}><option value="240">240 FPS (iPhone)</option><option value="120">120 FPS</option><option value="60">60 FPS</option><option value="480">480 FPS</option><option value="30">30 FPS (Real Time)</option></select>
                  <FrameInputs form={cmjForm} setForm={setCmjForm} inp={inp} lbl={lbl} fields={[{key:'startTime',label:'Start Time',placeholder:'e.g. 0:03.20'},{key:'bottomTime',label:'Bottom of Loading Phase',placeholder:'e.g. 0:03.20',optional:true},{key:'takeoffTime',label:'Takeoff Time',placeholder:'e.g. 0:03.20'},{key:'landingTime',label:'Landing Time',placeholder:'e.g. 0:03.20'},{key:'stabilizationTime',label:'Landing Stabilization',placeholder:'e.g. 0:03.20',optional:true},{key:'uprightTime',label:'Return to Upright',placeholder:'e.g. 0:03.20',optional:true}]}/>
                  {cmjErr&&<div style={{color:C.red,fontSize:13,marginTop:8,padding:'10px',background:'rgba(248,81,73,0.1)',borderRadius:8}}>{cmjErr}</div>}
                  <button style={btn('gold')} onClick={calcCMJHandler}>Calculate</button>
                </div>
                {cmjResult&&(
                  <div style={{...card,border:'1px solid rgba(163,113,247,0.4)',background:'rgba(163,113,247,0.06)',textAlign:'center'}}>
                    <div style={{fontSize:11,color:C.purple,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:8}}>Model-Predicted Velocity Ceiling</div>
                    <div style={{fontSize:56,fontWeight:700,color:C.white,letterSpacing:'-2px',marginBottom:4}}>{cmjResult.estimatedVelocity.toFixed(1)}<span style={{fontSize:18,color:C.textMuted,fontWeight:400}}> MPH</span></div>
                    <div style={{fontSize:12,color:C.textMuted,marginBottom:8}}>video-estimated, not a measurement · roughly the hardest this jump profile predicts, exceeded only ~{cmjResult.estimatedVelocityExceedancePct}% of the time</div>
                    <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:12}}>
                      {[{l:'Jump Height',v:`${cmjResult.jumpHeightIn.toFixed(1)} in`},{l:'RSI-Mod',v:cmjResult.rsiMod.toFixed(2)},{l:'Peak Power/kg',v:`${cmjResult.peakPowerPerKg.toFixed(1)} W/kg`},{l:'Flight Time',v:`${cmjResult.flightTime.toFixed(3)}s`}].map(m=>(
                        <div key={m.l} style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:'10px'}}>
                          <div style={{fontSize:10,color:C.purple,marginBottom:3}}>{m.l}</div>
                          <div style={{fontSize:16,fontWeight:700,color:C.white}}>{m.v}</div>
                        </div>
                      ))}
                    </div>
                    {(cmjResult.eccentricDurationSec!=null||cmjResult.concentricDurationSec!=null||cmjResult.landingStabilizationSec!=null||cmjResult.returnToUprightSec!=null)&&(
                      <div style={{marginBottom:12}}>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:6}}>Video-Derived Timing (timing only -- not force)</div>
                        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
                          {[{l:'Eccentric Duration',v:cmjResult.eccentricDurationSec,u:'s',digits:2},{l:'Concentric Duration',v:cmjResult.concentricDurationSec,u:'s',digits:2},{l:'Landing Stabilization',v:cmjResult.landingStabilizationSec,u:'s',digits:2},{l:'Return to Upright',v:cmjResult.returnToUprightSec,u:'s',digits:2},{l:'Concentric Impulse (full phase)',v:cmjResult.concentricImpulseNs,u:' N·s',digits:0}].filter(m=>m.v!=null).map(m=>(
                            <div key={m.l} style={{background:'rgba(163,113,247,0.08)',borderRadius:8,padding:'10px'}}>
                              <div style={{fontSize:10,color:C.purple,marginBottom:3}}>{m.l}</div>
                              <div style={{fontSize:16,fontWeight:700,color:C.white}}>{m.v.toFixed(m.digits)}{m.u}</div>
                            </div>
                          ))}
                        </div>
                        {cmjResult.concentricImpulseNs!=null&&<div style={{fontSize:9,color:C.textDim,marginTop:6}}>Concentric Impulse is a physics estimate across the whole push, not CI-100 (which needs a force plate and measures only the first 100ms).</div>}
                      </div>
                    )}
                    <button style={{...btn('gold'),marginTop:0}} onClick={saveCMJ}>Save to Profile</button>
                    {cmjSaved&&<div style={{textAlign:'center',color:C.teal,fontSize:13,fontWeight:600,marginTop:8}}>✓ Saved!</div>}
                    {cmjSaveError&&<div style={{textAlign:'center',color:C.red,fontSize:13,fontWeight:600,marginTop:8,padding:'10px',background:'rgba(248,81,73,0.1)',borderRadius:8}}>{cmjSaveError}</div>}
                  </div>
                )}
                {cmjResults.length>1&&(()=>{
                  const asc=[...cmjResults].reverse()
                  const heightHist=asc.map(r=>({date:r.test_date,value:r.jump_height_in})).filter(h=>h.value!=null)
                  const rsiHist=asc.map(r=>({date:r.test_date,value:r.rsi_mod})).filter(h=>h.value!=null)
                  const powerHist=asc.map(r=>({date:r.test_date,value:r.peak_power_per_kg})).filter(h=>h.value!=null)
                  return (
                    <div style={card}>
                      <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:10}}>CMJ Trends</div>
                      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:10}}>
                        {[{label:'Jump Height',hist:heightHist,color:C.gold,unit:' in'},{label:'RSI-Mod',hist:rsiHist,color:C.teal,unit:''},{label:'Peak Power',hist:powerHist,color:C.blue,unit:' W/kg'}].map(m=>(
                          <div key={m.label}>
                            <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>{m.label}</div>
                            {m.hist.length>1?<MiniSparkline data={m.hist} color={m.color} unit={m.unit} height={70}/>:<div style={{fontSize:11,color:C.textDim,padding:'20px 0',textAlign:'center' as const}}>Not enough data</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })()}
                {cmjResults.length>0&&(
                  <div>
                    <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:10}}>CMJ History</div>
                    {cmjResults.map((r:any,i:number)=>(
                      <div key={i} style={card}>
                        <div style={{display:'flex',justifyContent:'space-between',marginBottom:8}}>
                          <span style={{fontSize:13,color:C.textMuted}}>{r.test_date}</span>
                          <span style={{fontSize:16,fontWeight:700,color:C.purple}}>{r.estimated_velocity?.toFixed(1)} mph<span style={{fontSize:11,color:C.textMuted,fontWeight:400}}> ceiling</span></span>
                        </div>
                        <div style={{display:'flex',gap:12,flexWrap:'wrap' as const}}>
                          <span style={{fontSize:12,color:C.gold}}>↑ {r.jump_height_in?.toFixed(1)} in</span>
                          <span style={{fontSize:12,color:C.teal}}>RSI {r.rsi_mod?.toFixed(2)}</span>
                          <span style={{fontSize:12,color:C.blue}}>{r.peak_power_per_kg?.toFixed(1)} W/kg</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {assessTab==='hop'&&profile&&(
              <div>
                <BackToBenchmarks onClick={()=>setAssessTab('benchmarks')}/>
                <HopTestPanel pitcherId={profile.id}/>
              </div>
            )}

            {assessTab==='pushup'&&profile&&(
              <div>
                <BackToBenchmarks onClick={()=>setAssessTab('benchmarks')}/>
                <PlyoPushupPanel pitcherId={profile.id}/>
              </div>
            )}

            {assessTab==='benchmarks'&&profile&&(
              <div>
                <TestCards onOpen={k=>setAssessTab(k)} items={[
                  {key:'cmj',title:'CMJ',blurb:'Squat down, then jump as high as you can.',
                    latest:cmjResults[0]?.jump_height_in!=null?`${cmjResults[0].jump_height_in.toFixed(1)} in jump height`:null,
                    latestDate:cmjResults[0]?.test_date??null,count:cmjResults.length},
                  {key:'hop',title:'Hop Test',blurb:'Hop in place again and again, landing on the same spot.',
                    latest:hopResults[0]?.avg_rsi!=null?`Average RSI ${hopResults[0].avg_rsi.toFixed(2)}`:null,
                    latestDate:hopResults[0]?.test_date??null,count:hopResults.length},
                  {key:'pushup',title:'Plyo Push-Up',blurb:'Push-ups explosive enough to leave the ground.',
                    latest:plyoResults[0]?.avg_flight_sec!=null?`${Math.round(plyoResults[0].avg_flight_sec*1000)} ms average flight`:null,
                    latestDate:plyoResults[0]?.test_date??null,count:plyoResults.length},
                  ...extraTestCards,
                ]}/>
                <AthleticBenchmarks pitcherId={profile.id} cmjResults={cmjResults}/>
              </div>
            )}

            {assessTab==='depth'&&profile&&(
              <div>
                <BackToBenchmarks onClick={()=>setAssessTab('benchmarks')}/>
                <DepthJumpPanel pitcherId={profile.id}/>
              </div>
            )}

            {assessTab==='mobility'&&profile&&(
              <div>
                <BackToBenchmarks onClick={()=>setAssessTab('benchmarks')}/>
                <MobilityTool pitcherId={profile.id}/>
              </div>
            )}

            {assessTab==='mechanics'&&profile&&(
              <PitchMechanics2D pitcherId={profile.id}/>
            )}
          </div>
        )}

        {/* LOG TAB */}
        {tab==='log'&&(
          <div>
            <div style={{fontSize:18,fontWeight:700,color:C.white,marginBottom:16}}>Log Session</div>
            <div style={card}>
              <label style={lbl}>Date</label>
              <input type="date" style={inp} value={logForm.date} onChange={e=>setLogForm(f=>({...f,date:e.target.value}))}/>
              <label style={lbl}>Velocity (mph)</label>
              <input type="text" inputMode="numeric" pattern="[0-9]*" style={inp} placeholder="e.g. 91" value={logForm.velocity} onChange={e=>setLogForm(f=>({...f,velocity:e.target.value}))}/>
              <label style={lbl}>Weight Lifted (lbs)</label>
              <input type="text" inputMode="numeric" pattern="[0-9]*" style={inp} placeholder="e.g. 225" value={logForm.weightLifted} onChange={e=>setLogForm(f=>({...f,weightLifted:e.target.value}))}/>
              <label style={lbl}>Sprint Time (sec)</label>
              <input type="text" inputMode="numeric" pattern="[0-9]*" step="0.1" style={inp} placeholder="e.g. 6.8" value={logForm.sprintTime} onChange={e=>setLogForm(f=>({...f,sprintTime:e.target.value}))}/>
              <label style={lbl}>Pitch Count</label>
              <input type="text" inputMode="numeric" pattern="[0-9]*" style={inp} placeholder="e.g. 45" value={logForm.pitchCount} onChange={e=>setLogForm(f=>({...f,pitchCount:e.target.value}))}/>
              <label style={lbl}>High Effort Throws</label>
              <input type="text" inputMode="numeric" pattern="[0-9]*" style={inp} placeholder="e.g. 20" value={logForm.highEffortThrows} onChange={e=>setLogForm(f=>({...f,highEffortThrows:e.target.value}))}/>
              <label style={lbl}>Overall Feeling — <span style={{color:C.gold,fontSize:16,fontWeight:700}}>{logForm.feeling}/10</span></label>
              <input type="range" min="1" max="10" style={{width:'100%',accentColor:C.gold,marginBottom:4}} value={logForm.feeling} onChange={e=>setLogForm(f=>({...f,feeling:parseInt(e.target.value)}))}/>
              <div style={{display:'flex',justifyContent:'space-between',fontSize:11,color:C.textDim,marginBottom:14}}><span>Poor</span><span>Great</span></div>
              <label style={lbl}>Arm Readiness <span style={{color:C.textDim,fontWeight:400}}>(optional)</span></label>
              <div style={{display:'flex',flexWrap:'wrap' as const,gap:8,marginBottom:14}}>
                {READINESS_OPTIONS.map(o=>(
                  <button key={o.value} onClick={()=>setReadiness(o.value)} style={{background:logForm.readiness===o.value?`${READINESS_COLORS[o.value]}26`:'transparent',color:logForm.readiness===o.value?READINESS_COLORS[o.value]:C.textMuted,border:`1px solid ${logForm.readiness===o.value?READINESS_COLORS[o.value]:C.border}`,borderRadius:20,padding:'6px 12px',fontSize:12,cursor:'pointer'}}>{o.label}</button>
                ))}
              </div>
              <label style={lbl}>Soreness</label>
              <div style={{display:'flex',flexWrap:'wrap' as const,gap:8,marginBottom:14}}>
                {SORENESS.map(a=>(
                  <button key={a} onClick={()=>toggleSoreness(a)} style={{background:logForm.soreness.includes(a)?'rgba(248,81,73,0.15)':'transparent',color:logForm.soreness.includes(a)?C.red:C.textMuted,border:`1px solid ${logForm.soreness.includes(a)?C.red:C.border}`,borderRadius:20,padding:'6px 12px',fontSize:12,cursor:'pointer'}}>{a}</button>
                ))}
              </div>
              <label style={lbl}>Notes</label>
              <textarea style={{...inp,minHeight:80,resize:'vertical' as const}} placeholder="How did the session feel?" value={logForm.notes} onChange={e=>setLogForm(f=>({...f,notes:e.target.value}))}/>
              <button style={btn('gold')} onClick={submitLog}>Save Entry</button>
              {logSaved&&<div style={{textAlign:'center',color:C.teal,fontSize:14,fontWeight:600,marginTop:8}}>✓ Saved!</div>}
              {logSaveError&&<div style={{textAlign:'center',color:C.red,fontSize:14,fontWeight:600,marginTop:8,padding:'10px',background:'rgba(248,81,73,0.1)',borderRadius:8}}>{logSaveError}</div>}
            </div>
            {logs.length>0&&(
              <div>
                <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:10}}>Recent Sessions</div>
                {logs.slice(0,10).map((log:any,i:number)=>(
                  <div key={i} style={card}>
                    <div style={{display:'flex',justifyContent:'space-between',marginBottom:8}}>
                      <span style={{fontSize:13,fontWeight:600,color:C.white}}>{log.log_date}</span>
                      <span style={{fontSize:12,fontWeight:700,color:log.feeling>=7?C.teal:log.feeling>=4?C.gold:C.red}}>{log.feeling}/10</span>
                    </div>
                    <div style={{display:'flex',gap:12,flexWrap:'wrap' as const}}>
                      {log.velocity&&<span style={{fontSize:12,color:C.gold}}>⚡ {log.velocity} mph</span>}
                      {log.weight_lifted&&<span style={{fontSize:12,color:C.teal}}>🏋 {log.weight_lifted} lbs</span>}
                      {log.sprint_time&&<span style={{fontSize:12,color:C.blue}}>🏃 {log.sprint_time}s</span>}
                      {log.readiness&&<span style={{fontSize:12,color:READINESS_COLORS[log.readiness]||C.textMuted}}>● {READINESS_OPTIONS.find(o=>o.value===log.readiness)?.label||log.readiness}</span>}
                      {log.soreness?.length>0&&<span style={{fontSize:12,color:C.red}}>🩺 {log.soreness.join(', ')}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MESSAGES TAB */}
        {tab==='iq'&&<PitchingIQTab/>}

      </div>
    </div>
  )
}
