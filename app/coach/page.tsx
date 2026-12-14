'use client'

import { useEffect, useState, useMemo, Fragment } from 'react'
import { parseSupersetLabel, splitSupersetLabel, displayOrder } from '@/lib/superset'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import PitchingIQTab from '@/app/components/PitchingIQTab'
import AthleticBenchmarks, { RecommendedWorkList } from '@/app/components/AthleticBenchmarks'
import TestCards, { BackToBenchmarks, type TestKey } from '@/app/components/TestCards'
import { BUILT_IN_EXERCISES, findExerciseByName } from '@/lib/exerciseLibrary'
import DepthJumpPanel from '@/app/components/DepthJumpPanel'
import MobilityTool from '@/app/components/MobilityTool'
import { useExtraTestCards } from '@/app/components/useExtraTestCards'
import HopTestPanel from '@/app/components/HopTestPanel'
import PlyoPushupPanel from '@/app/components/PlyoPushupPanel'
import PitchMechanics2D from '@/app/components/PitchMechanics2D'
import JumpVideoTool, { type CmjFormTimes } from '@/app/components/JumpVideoTool'
import BarSpeedTool from '@/app/components/BarSpeedTool'
import SprintVideoTool from '@/app/components/SprintVideoTool'
import ProgressOverview from '@/app/components/ProgressOverview'
import MiniSparkline from '@/app/components/MiniSparkline'
import TestVideoLink from '@/app/components/TestVideoLink'
import { useTestVideos } from '@/lib/testVideos'
import { restDaysRequired, daysUntilClearToThrow } from '@/lib/pitchSmart'
import { bundleAllPrinciples, formatPrinciplesForPrompt, summarizePrinciples, type PrinciplesSection } from '@/lib/principlesSections'
import { checkDeprecated, checkEquipmentTier, checkGateRequirement, checkThrowingIntent, checkCNSAdjacency, computeAthleteConstraints, renderAthleteConstraintsBlock, type EngineAthleteState, type EngineExercise, type EngineSlot } from '@/lib/engine'
import { parseTime, calcCMJFn, classifyCMJ, validateCMJTimestamps } from '@/lib/cmj'
import { CATEGORY_ORDER, CATEGORY_COLORS } from '@/lib/exerciseCategories'
import { currentWeekOf, addWeeks } from '@/lib/weekUtils'
import { intentLabel, gateLabel, stageLabel, tierLabel } from '@/lib/plainLanguage'
import {
  HUMERAL_TORSION_HOW_TO_TEST, FEMORAL_TORSION_HOW_TO_TEST, FOOT_ARCH_HOW_TO_TEST,
  ELBOW_CARRYING_ANGLE_HOW_TO_TEST, ELBOW_LAXITY_HOW_TO_TEST,
  SHOULDER_LAXITY_HOW_TO_TEST, HIP_LAXITY_HOW_TO_TEST,
} from '@/lib/bodyType'
import { flaggedPowerTests, flaggedMobilityScreens } from '@/lib/benchmarks'
import { DEFAULT_DRILL_VIDEOS } from '@/lib/drillVideos'

const C = {
  bg:'#0d1117',bg2:'#161b22',bg3:'#1c2333',border:'#30363d',
  gold:'#e8b84b',goldDim:'#a07c28',goldBg:'rgba(232,184,75,0.08)',
  teal:'#39d353',tealDim:'#1a6b29',
  red:'#f85149',redBg:'rgba(248,81,73,0.1)',
  blue:'#58a6ff',blueBg:'rgba(88,166,255,0.08)',
  purple:'#a371f7',purpleBg:'rgba(163,113,247,0.08)',
  text:'#e6edf3',textMuted:'#7d8590',textDim:'#484f58',white:'#ffffff',
}

const getEffectiveVelocity = (selected: any, cmjResults: any[]) => {
  const predictedV = cmjResults?.[0]?.estimated_velocity
  if (predictedV) return predictedV
  return selected?.avg_velocity || 0
}

// CATEGORY_ORDER's sequence IS the program-builder's layout order — see
// lib/exerciseCategories.ts for why Speed/Power sits where it does.
const CATEGORIES = CATEGORY_ORDER.map(key => ({ key, ...CATEGORY_COLORS[key] }))
const CAT_MAP:Record<string,typeof CATEGORIES[0]> = Object.fromEntries(CATEGORIES.map(c=>[c.key,c]))

const CNS_COLORS:Record<string,{bg:string,border:string,text:string,dot:string}> = {
  'High':     { bg:'rgba(248,81,73,0.12)',  border:'rgba(248,81,73,0.5)',  text:'#f85149', dot:'#f85149' },
  'Moderate': { bg:'rgba(232,184,75,0.12)', border:'rgba(232,184,75,0.5)', text:'#e8b84b', dot:'#e8b84b' },
  'Low':      { bg:'rgba(57,211,83,0.12)',  border:'rgba(57,211,83,0.5)',  text:'#39d353', dot:'#39d353' },
}

const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']

// Renders a program entry's prescription for both display and re-export (Copy Week). Most
// entries are "SxR @ Load%" (sets, reps, optional %1RM or throwing-intent load); a bare-count
// throwing entry ("35 @ I4", see parseAndImportProgram) has no sets/reps at all -- ex.count is
// set instead, and this is the one place both shapes get rendered consistently rather than
// each call site assuming every entry has sets/reps.
// Load is either a bare %1RM number (append "%") or an RPE token like "RPE 7" (render as-is) --
// a real test run showed every RPE-formatted load silently losing its "%" and becoming
// "RPE 7%" once this always assumed %1RM. Only bare-digit loads get the "%" suffix now.
const formatLoadSuffix=(load?:string|null)=>{
  if(!load) return ''
  return /^\d+%?$/.test(load)?` @ ${load.replace(/%$/,'')}%`:` @ ${load}`
}

const formatPrescription=(ex:{sets?:number|null,reps?:number|null,count?:number|null,load?:string|null,intent_level?:string|null})=>{
  if(ex.count!=null) return `${ex.count}${ex.intent_level?` @ ${ex.intent_level}`:''}`
  return `${ex.sets}x${ex.reps}${formatLoadSuffix(ex.load)}`
}

// Display-only sibling of formatPrescription -- that one's output round-trips through
// serializeWeek/copyWeekToClipboard/parseAndImportProgram (the "I4" token has to stay a
// literal I4 for re-import to parse it), so it can't be touched. This is for the Program tab
// grid cell only: plain label as the primary text, raw code kept as a small secondary line for
// anyone who wants it.
const formatPrescriptionPlain=(ex:{sets?:number|null,reps?:number|null,count?:number|null,load?:string|null,intent_level?:string|null}):{main:string,code:string|null}=>{
  if(ex.count!=null){
    if(ex.intent_level) return {main:`${ex.count} throws — ${intentLabel(ex.intent_level).plain}`,code:ex.intent_level}
    return {main:`${ex.count} throws`,code:null}
  }
  return {main:`${ex.sets}x${ex.reps}${formatLoadSuffix(ex.load)}`,code:null}
}

// The lib/engine/* rule files (gateRequirement, equipmentGate, throwingIntentGate) produce
// their own reason strings with raw codes embedded ("requires gate G1", "tagged E2", "I4
// throwing intent"), surfaced to the coach via parseAndImportProgram's skipped[] summary below.
// Not touching those files -- wrapping the string at its one display site instead, same
// plain-label-primary/code-secondary pattern as everywhere else in this file. Generic token
// replacement rather than matching each rule's exact phrasing, so it doesn't silently stop
// working if a reason string's wording changes later.
const humanizeReason=(reason:string):string=>reason
  .replace(/\b(G[1-4]|T[1-4])\b/g,(m)=>`${gateLabel(m).plain} (${m})`)
  .replace(/\b(E[1-3])\b/g,(m)=>`${tierLabel(m).plain} (${m})`)
  .replace(/\b(I[1-5])\b/g,(m)=>`${intentLabel(m).plain} (${m})`)

const serializeWeek=(structured:any)=>{
  const blocks:string[]=[]
  for(const day of DAYS){
    const dayLines:string[]=[]
    for(const cat of CATEGORIES){
      const key=`${day}___${cat.key}`
      const items=structured[key]||[]
      for(const ex of items){
        // A superset label ("A1") goes in an optional 4th field so a copied week re-imports intact.
        const ssLabel=parseSupersetLabel(ex.ss)
        dayLines.push(`${cat.key} | ${ex.name} | ${formatPrescription(ex)}${ssLabel?` | ${ssLabel}`:''}`)
      }
    }
    if(dayLines.length>0){
      blocks.push(`${day.toUpperCase()}\n${dayLines.join('\n')}`)
    }
  }
  return blocks.join('\n\n')
}

// CMJ_THRESHOLDS / classifyCMJ now live in lib/cmj.ts (imported above) -- previously duplicated
// byte-for-byte here and in app/pitcher/page.tsx.

const TIER_COLORS:Record<string,{bg:string,border:string,text:string}> = {
  'Above Average':{bg:'rgba(57,211,83,0.12)',border:'rgba(57,211,83,0.4)',text:'#39d353'},
  'Good':{bg:'rgba(88,166,255,0.12)',border:'rgba(88,166,255,0.4)',text:'#58a6ff'},
  'Developing':{bg:'rgba(232,184,75,0.12)',border:'rgba(232,184,75,0.4)',text:'#e8b84b'},
  'Limited':{bg:'rgba(248,81,73,0.12)',border:'rgba(248,81,73,0.4)',text:'#f85149'},
  'No Data':{bg:'rgba(72,79,88,0.12)',border:'rgba(72,79,88,0.4)',text:'#484f58'},
}

const CLASS_COLORS:Record<string,{bg:string,border:string,text:string}> = {
  'Well Developed':{bg:'rgba(57,211,83,0.1)',border:'rgba(57,211,83,0.35)',text:'#39d353'},
  'Rate Limiter':{bg:'rgba(88,166,255,0.1)',border:'rgba(88,166,255,0.35)',text:'#58a6ff'},
  'Magnitude Limiter':{bg:'rgba(232,184,75,0.1)',border:'rgba(232,184,75,0.35)',text:'#e8b84b'},
  'Both Limited':{bg:'rgba(248,81,73,0.1)',border:'rgba(248,81,73,0.35)',text:'#f85149'},
  'Developing':{bg:'rgba(163,113,247,0.1)',border:'rgba(163,113,247,0.35)',text:'#a371f7'},
  'No Data':{bg:'rgba(72,79,88,0.1)',border:'rgba(72,79,88,0.35)',text:'#7d8590'},
}

const READINESS_OPTIONS = [
  {value:'trusts_it',label:'Trusts It'},
  {value:'hesitant',label:'Hesitant'},
  {value:'guarding',label:'Guarding'},
]
const READINESS_COLORS:Record<string,string> = {trusts_it:'#39d353',hesitant:'#e8b84b',guarding:'#f85149'}
// RTT-phase UI removed for a rework (the phase/tier model wasn't landing well) — the
// profiles.rtt_phase column and its data are untouched, so this can come back cleanly later.


function parsePrinciples(text:string): Record<string,{sets:string,reps:string,load:string}> {
  const result:Record<string,{sets:string,reps:string,load:string}> = {}
  if (!text) return result
  const lines = text.split('\n')
  for (const line of lines) {
    const match = line.match(/^([^:0-9]+?)[\s:]+(\d+)\s*[x×]\s*(\d+)(?:\s*@\s*(\d+)%?)?/i)
    if (match) {
      const name = match[1].trim().toLowerCase()
      result[name] = { sets: match[2], reps: match[3], load: match[4]||'' }
    }
  }
  return result
}

function lookupPrescription(exerciseName:string, parsed:Record<string,{sets:string,reps:string,load:string}>) {
  const key = exerciseName.toLowerCase()
  if (parsed[key]) return parsed[key]
  for (const [k,v] of Object.entries(parsed)) {
    if (key.includes(k) || k.includes(key)) return v
  }
  return null
}

function Avatar({name,size=36}:{name:string,size?:number}){
  const ini=name.split(' ').map((w:string)=>w[0]).join('').toUpperCase().slice(0,2)
  const bgs=[C.goldDim,'#1a4a6b','#2d6a4f','#5a2080','#6b1a1a']
  return <div style={{width:size,height:size,borderRadius:'50%',background:bgs[name.charCodeAt(0)%bgs.length],color:C.white,display:'flex',alignItems:'center',justifyContent:'center',fontSize:size*0.35,fontWeight:700,flexShrink:0,border:`1px solid ${C.border}`}}>{ini}</div>
}

function CNSDot({cns}:{cns:string}){
  const col = CNS_COLORS[cns]||CNS_COLORS['Low']
  return <span title={`CNS: ${cns}`} style={{display:'inline-block',width:7,height:7,borderRadius:'50%',background:col.dot,flexShrink:0,marginTop:1}}/>
}

function TierBadge({tier}:{tier:string}){
  const col = TIER_COLORS[tier]||TIER_COLORS['No Data']
  return <span style={{background:col.bg,border:`1px solid ${col.border}`,color:col.text,fontSize:9,fontWeight:700,padding:'2px 7px',borderRadius:4,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>{tier}</span>
}

// Shared by every assessment that closes the loop into an exercise suggestion (CMJ Neuro
// Classification, Mobility Screen fails, Arm Care flags) — one rendering, one place to fix
// styling/behavior instead of three copies drifting apart.
function RecommendedExercisesBlock({exercises, notes, accentColor, parsedPrinciples}:{exercises:any[], notes?:string|null, accentColor:string, parsedPrinciples:Record<string,{sets:string,reps:string,load:string}>}){
  if (!exercises.length) return null
  return (
    <div>
      <div style={{fontSize:10,color:accentColor,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:8}}>Recommended Exercises</div>
      {notes&&<div style={{fontSize:11,color:C.textMuted,padding:'8px 10px',background:'rgba(0,0,0,0.2)',borderRadius:6,marginBottom:8,lineHeight:1.5}}>{notes}</div>}
      <div style={{display:'flex',flexDirection:'column' as const,gap:6}}>
        {exercises.map((ex:any)=>{
          const catCol=CAT_MAP[ex.category]
          const cnsCol=CNS_COLORS[ex.cns]||CNS_COLORS['Low']
          const prescription=lookupPrescription(ex.name,parsedPrinciples)
          return(
            <div key={ex.id} style={{background:'rgba(0,0,0,0.2)',borderRadius:6,padding:'8px 12px',display:'flex',alignItems:'center',gap:10}}>
              <div style={{width:3,height:24,borderRadius:2,background:catCol?.color||C.textMuted,flexShrink:0}}/>
              <div style={{flex:1}}>
                <div style={{fontSize:12,fontWeight:600,color:C.white}}>{ex.name}</div>
                <div style={{display:'flex',gap:6,marginTop:2,alignItems:'center'}}>
                  <span style={{fontSize:10,color:cnsCol.text}}>{ex.cns} CNS</span>
                  <span style={{fontSize:10,color:catCol?.color||C.textMuted}}>{ex.category}</span>
                  {prescription&&<span style={{fontSize:10,color:C.gold,fontWeight:600}}>{prescription.sets}x{prescription.reps}{prescription.load?` @ ${prescription.load}%`:''}</span>}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const BLANK_CUSTOM = {name:'',pattern:'',category:'Main Exercises',cns:'Moderate',description:'',ground_contacts_per_rep:''}

export default function CoachDashboard(){
  const [user,setUser]=useState<any>(null)
  const [pitchers,setPitchers]=useState<any[]>([])
  const [lastLogDates,setLastLogDates]=useState<Record<string,string|null>>({})
  // When each athlete last opened their dashboard (athlete_last_seen, see sql/athlete_last_seen.sql).
  // lastSeenTracked is false when that table doesn't exist yet, so the screen can say so plainly.
  const [lastSeen,setLastSeen]=useState<Record<string,string>>({})
  const [lastSeenTracked,setLastSeenTracked]=useState(true)
  const [selected,setSelected]=useState<any>(null)
  const [throwEntries, setThrowEntries] = useState<any[]>([])
  const [showThrowEntries,setShowThrowEntries]=useState(false)
  const [newThrowEntry,setNewThrowEntry]=useState({label:'',weekly_count:'',surface:'',effort_tier:''})
  // The 'benchmarks' tab is the combined Tests & Benchmarks landing view. testView is which test's tool is
  // open inside it (null = the landing view with the test cards and benchmark list).
  const [tab,setTab]=useState('benchmarks')
  const [testView,setTestView]=useState<TestKey|null>(null)
  const extraTestCards=useExtraTestCards(selected?.id)
  const [plyoResults,setPlyoResults]=useState<{avg_flight_sec:number|null,test_date:string}[]>([])
  const [view,setView]=useState('roster')
  const [loading,setLoading]=useState(true)
  const [program,setProgram]=useState<any>(null)
  const [viewingWeekOf,setViewingWeekOf]=useState<string>(currentWeekOf())
  const [structuredDays,setStructuredDays]=useState<any>({})
  const [logs,setLogs]=useState<any[]>([])
  const [cmjResults,setCmjResults]=useState<any[]>([])
  const [hopResults,setHopResults]=useState<any[]>([])
  const [latestBenchmarks,setLatestBenchmarks]=useState<any>(null)
  const [latestMobilityScreens,setLatestMobilityScreens]=useState<any>(null)
  const [editingProfile,setEditingProfile]=useState(false)
  const [profileForm,setProfileForm]=useState({
    height_in:'',weight_lbs:'',somatotype:'',isa_classification:'',
    humeral_torsion_throwing_arm:'',humeral_torsion_glove_arm:'',
    femoral_torsion_trail_leg:'',femoral_torsion_lead_leg:'',
    foot_arch_type:'',elbow_carrying_angle:'',elbow_laxity:'',
    shoulder_laxity:'',hip_laxity:'',
    upper_arm_in:'',forearm_in:'',upper_leg_in:'',lower_leg_in:'',shoulder_width_in:'',trunk_length_in:'',
  })
  const [profileSaveError,setProfileSaveError]=useState('')
  const [cmjModal,setCmjModal]=useState(false)
  const [cmjForm,setCmjForm]=useState({date:new Date().toISOString().split('T')[0],bodyweight:'',weightUnit:'lbs',fps:'240',startTime:'',bottomTime:'',takeoffTime:'',landingTime:'',stabilizationTime:'',uprightTime:''})
  const [cmjCalc,setCmjCalc]=useState<any>(null)
  const [cmjErr,setCmjErr]=useState('')
  const [cmjSaving,setCmjSaving]=useState(false)
  const [cmjEditingId,setCmjEditingId]=useState<string|null>(null)
  const [showCmjHistory,setShowCmjHistory]=useState(false)
  const [principles,setPrinciples]=useState('')
  const [promptSectionSummary,setPromptSectionSummary]=useState('')
  const [coachNoteModal,setCoachNoteModal]=useState(false)
  const [coachNoteText,setCoachNoteText]=useState('')
  const [cellNotes,setCellNotes]=useState<Record<string,string>>({})
  const [expandedCell,setExpandedCell]=useState<string|null>(null)
  const [copyModal,setCopyModal]=useState<{ex:any,fromKey:string}|null>(null)
  const [copyToPitcher,setCopyToPitcher]=useState<any>(null)
  const [copyToDay,setCopyToDay]=useState<string>('')
  const [copyToCat,setCopyToCat]=useState<string>('')
  const [copySaving,setCopySaving]=useState(false)
  const [importModal,setImportModal]=useState(false)
  const [importText,setImportText]=useState('')
  const [importSaving,setImportSaving]=useState(false)
  const [copySuccess,setCopySuccess]=useState(false)
  const [importResult,setImportResult]=useState<string|null>(null)
  const [exerciseImportModal,setExerciseImportModal]=useState(false)
  const [exerciseImportText,setExerciseImportText]=useState('')
  const [exerciseImportSaving,setExerciseImportSaving]=useState(false)
  const [exerciseImportResult,setExerciseImportResult]=useState<string|null>(null)
  const [backfillRunning,setBackfillRunning]=useState(false)
  const [backfillResult,setBackfillResult]=useState<string|null>(null)
  const [showPicker,setShowPicker]=useState(false)
  const [pickerCell,setPickerCell]=useState<{day:string,cat:string}|null>(null)
  const [addError,setAddError]=useState('')
  const [pickerSearch,setPickerSearch]=useState('')
  const [pickerCNS,setPickerCNS]=useState('All')
  const [pickerCat,setPickerCat]=useState('All')
  const [addForm,setAddForm]=useState<any>(null)
  const [exerciseVideos,setExerciseVideos]=useState<Record<string,string>>({})
  const [videoInput,setVideoInput]=useState('')
  const [videoSaved,setVideoSaved]=useState(false)
  const [customExercises,setCustomExercises]=useState<any[]>([])
  const [showCustomForm,setShowCustomForm]=useState(false)
  const [customForm,setCustomForm]=useState<any>(BLANK_CUSTOM)
  const [customSaving,setCustomSaving]=useState(false)
  const [overrides,setOverrides]=useState<Record<string,any>>({})
  const [editingExercise,setEditingExercise]=useState<any>(null)
  const [editForm,setEditForm]=useState<any>(null)
  const [editSaving,setEditSaving]=useState(false)
  const [editingProgramItem,setEditingProgramItem]=useState<{key:string,idx:number}|null>(null)
  const [libSearch,setLibSearch]=useState('')
  const [libCat,setLibCat]=useState('All')
  const [recommendationRules,setRecommendationRules]=useState<any[]>([])

  const router=useRouter()
  const supabase=createClient()
  const {videos:testVideos, saveVideo:saveTestVideo} = useTestVideos()
  const parsedPrinciples = useMemo(()=>parsePrinciples(principles),[principles])

  const EXERCISE_DB = useMemo(()=>{
    return [...BUILT_IN_EXERCISES,...customExercises].map(ex=>{
      const ov=overrides[ex.id]
      if (!ov) return ex
      return {...ex,...ov}
    })
  },[customExercises,overrides])

  useEffect(()=>{
    const init=async()=>{
      const {data:{user}}=await supabase.auth.getUser()
      if (!user){router.push('/auth/login');return}
      setUser(user)
      const {data:profile,error:profileError}=await supabase.from('profiles').select('role').eq('id',user.id).maybeSingle()
      // A failed/missing profile lookup used to fall through to router.push('/pitcher') the
      // same as "not a coach" -- combined with the pitcher page's equivalent guard, a transient
      // failure here could ping-pong a real coach between /coach and /pitcher. Sign out and
      // send to login instead of guessing.
      if (profileError || !profile) {
        console.error('coach dashboard: failed to load profile role',profileError)
        await supabase.auth.signOut();router.push('/auth/login');return
      }
      if (profile.role!=='coach'){router.push('/pitcher');return}
      const {data:ps}=await supabase.from('profiles').select('*').eq('role','pitcher').order('full_name')
      setPitchers(ps||[])
      // For the Adherence view -- one lightweight query for the whole roster's log dates,
      // reduced to each pitcher's most recent log_date client-side (no Postgres aggregate
      // query needed at this data volume). Ordering by log_date ascending means later rows
      // overwrite earlier ones in the reduce, so what's left is the max per pitcher.
      const {data:allLogs}=await supabase.from('session_logs').select('pitcher_id,log_date').order('log_date',{ascending:true})
      if (allLogs){
        const lastLog:Record<string,string|null>={}
        allLogs.forEach((l:any)=>{lastLog[l.pitcher_id]=l.log_date})
        setLastLogDates(lastLog)
      }
      const {data:seenRows,error:seenErr}=await supabase.from('athlete_last_seen').select('pitcher_id,last_seen_at')
      if (seenErr){setLastSeenTracked(false)}
      else{
        const seen:Record<string,string>={}
        ;(seenRows||[]).forEach((r:any)=>{seen[r.pitcher_id]=r.last_seen_at})
        setLastSeen(seen)
      }
      const {data:pr}=await supabase.from('principles').select('*').maybeSingle()
      if (pr){setPrinciples(pr.content)}
      const {data:vids}=await supabase.from('exercise_videos').select('*')
      {const vm:Record<string,string>={...DEFAULT_DRILL_VIDEOS};(vids||[]).forEach((v:any)=>{vm[v.exercise_id]=v.video_url});setExerciseVideos(vm)}
      const {data:custom}=await supabase.from('custom_exercises').select('*').order('created_at')
      if (custom){setCustomExercises(custom.map((c:any)=>({...c,id:c.exercise_id})))}
      const {data:ovs}=await supabase.from('exercise_overrides').select('*')
      if (ovs){const om:Record<string,any>={};ovs.forEach((o:any)=>{om[o.exercise_id]={name:o.name,category:o.category,cns:o.cns,pattern:o.pattern,description:o.description}});setOverrides(om)}
      const {data:rules}=await supabase.from('recommendation_rules').select('*')
      if (rules){setRecommendationRules(rules)}
      setLoading(false)
    }
    init()
  },[])

  // Fetches THIS week specifically (exact week_of match) -- never "latest." If no row exists
  // for the current week, copies the most recent PRIOR week's structured_days forward as a
  // starting template (carried_forward:true, first_edited_at:null) so the coach isn't starting
  // from zero every week -- but that copied content must not count as real prescribed load
  // until it's actually edited (see lib/engine/athleteConstraints.ts's carried-forward
  // exclusion). Past weeks with nothing written are never synthesized -- only the current week
  // auto-copies forward.
  const loadProgramForWeek=async(pitcherId:string,weekOf:string)=>{
    setViewingWeekOf(weekOf)
    const {data:row}=await supabase.from('programs').select('*').eq('pitcher_id',pitcherId).eq('week_of',weekOf).maybeSingle()
    if (row){
      setProgram(row);setStructuredDays(row.structured_days||{});setCellNotes(row.days||{})
      return
    }
    if (weekOf!==currentWeekOf()){
      setProgram(null);setStructuredDays({});setCellNotes({})
      return
    }
    const {data:prevRow}=await supabase.from('programs').select('structured_days,days')
      .eq('pitcher_id',pitcherId).lt('week_of',weekOf).order('week_of',{ascending:false}).limit(1).maybeSingle()
    if (!prevRow){
      // Never programmed before -- leave blank; saveProgram's insert path creates the first
      // real (non-carried-forward) row on the coach's first edit.
      setProgram(null);setStructuredDays({});setCellNotes({})
      return
    }
    const {data:created}=await supabase.from('programs').insert({
      pitcher_id:pitcherId,week_of:weekOf,
      structured_days:prevRow.structured_days||{},days:prevRow.days||{},
      carried_forward:true,first_edited_at:null,created_via:'rollover',
    }).select().single()
    setProgram(created||null);setStructuredDays(created?.structured_days||{});setCellNotes(created?.days||{})
  }

  const navigateWeek=async(delta:number)=>{
    if (!selected)return
    await loadProgramForWeek(selected.id,addWeeks(viewingWeekOf,delta))
  }
  const jumpToCurrentWeek=async()=>{
    if (!selected)return
    await loadProgramForWeek(selected.id,currentWeekOf())
  }

  const selectPitcher=async(p:any)=>{
    setSelected(p);setTab('benchmarks');setTestView(null);setView('roster')
    setEditingProfile(false);setProfileSaveError('')
    setProfileForm({
      height_in:p.height_in?.toString()||'',weight_lbs:p.weight_lbs?.toString()||'',somatotype:p.somatotype||'',isa_classification:p.isa_classification||'',
      humeral_torsion_throwing_arm:p.humeral_torsion_throwing_arm||'',humeral_torsion_glove_arm:p.humeral_torsion_glove_arm||'',
      femoral_torsion_trail_leg:p.femoral_torsion_trail_leg||'',femoral_torsion_lead_leg:p.femoral_torsion_lead_leg||'',
      foot_arch_type:p.foot_arch_type||'',elbow_carrying_angle:p.elbow_carrying_angle||'',elbow_laxity:p.elbow_laxity||'',
      shoulder_laxity:p.shoulder_laxity||'',hip_laxity:p.hip_laxity||'',
      upper_arm_in:p.upper_arm_in?.toString()||'',forearm_in:p.forearm_in?.toString()||'',
      upper_leg_in:p.upper_leg_in?.toString()||'',lower_leg_in:p.lower_leg_in?.toString()||'',
      shoulder_width_in:p.shoulder_width_in?.toString()||'',trunk_length_in:p.trunk_length_in?.toString()||'',
    })
    const [logsRes,cmjRes,,throwRes,hopRes,benchRes,screenRes,plyoRes]=await Promise.all([
      supabase.from('session_logs').select('*').eq('pitcher_id',p.id).order('log_date',{ascending:false}),
      supabase.from('cmj_results').select('*').eq('pitcher_id',p.id).order('test_date',{ascending:false}),
      loadProgramForWeek(p.id,currentWeekOf()),
      supabase.from('throw_volume_entries').select('*').eq('pitcher_id',p.id).order('created_at'),
      supabase.from('hop_test_results').select('*').eq('pitcher_id',p.id).order('test_date',{ascending:false}),
      supabase.from('athletic_benchmarks').select('*').eq('pitcher_id',p.id).order('test_date',{ascending:false}).limit(1).maybeSingle(),
      supabase.from('mobility_screens').select('*').eq('pitcher_id',p.id).order('test_date',{ascending:false}).limit(1).maybeSingle(),
      supabase.from('plyo_pushup_assessments').select('*').eq('pitcher_id',p.id).order('test_date',{ascending:false}),
    ])
    setPlyoResults(plyoRes.data||[])
    setLogs(logsRes.data||[])
    setCmjResults(cmjRes.data||[])
    setThrowEntries(throwRes.data||[])
    setHopResults(hopRes.data||[])
    setLatestBenchmarks(benchRes.data||null)
    setLatestMobilityScreens(screenRes.data||null)
  }

  const saveProfileClassification=async()=>{
    if (!selected)return
    setProfileSaveError('')
    const update={
      height_in:profileForm.height_in?parseFloat(profileForm.height_in):null,
      weight_lbs:profileForm.weight_lbs?parseFloat(profileForm.weight_lbs):null,
      somatotype:profileForm.somatotype||null,
      isa_classification:profileForm.isa_classification||null,
      humeral_torsion_throwing_arm:profileForm.humeral_torsion_throwing_arm||null,
      humeral_torsion_glove_arm:profileForm.humeral_torsion_glove_arm||null,
      femoral_torsion_trail_leg:profileForm.femoral_torsion_trail_leg||null,
      femoral_torsion_lead_leg:profileForm.femoral_torsion_lead_leg||null,
      foot_arch_type:profileForm.foot_arch_type||null,
      elbow_carrying_angle:profileForm.elbow_carrying_angle||null,
      elbow_laxity:profileForm.elbow_laxity||null,
      shoulder_laxity:profileForm.shoulder_laxity||null,
      hip_laxity:profileForm.hip_laxity||null,
      upper_arm_in:profileForm.upper_arm_in?parseFloat(profileForm.upper_arm_in):null,
      forearm_in:profileForm.forearm_in?parseFloat(profileForm.forearm_in):null,
      upper_leg_in:profileForm.upper_leg_in?parseFloat(profileForm.upper_leg_in):null,
      lower_leg_in:profileForm.lower_leg_in?parseFloat(profileForm.lower_leg_in):null,
      shoulder_width_in:profileForm.shoulder_width_in?parseFloat(profileForm.shoulder_width_in):null,
      trunk_length_in:profileForm.trunk_length_in?parseFloat(profileForm.trunk_length_in):null,
    }
    const {error}=await supabase.from('profiles').update(update).eq('id',selected.id)
    if (error){
      console.error('coach dashboard: failed to save profile classification',error)
      setProfileSaveError('Could not save — check your connection and try again.')
      return
    }
    setSelected((prev:any)=>({...prev,...update}))
    setEditingProfile(false)
  }

  const refetchThrowEntries=async()=>{
    if (!selected)return
    const {data}=await supabase.from('throw_volume_entries').select('*').eq('pitcher_id',selected.id).order('created_at')
    setThrowEntries(data||[])
  }

  const addThrowEntry=async()=>{
    if (!selected||!newThrowEntry.label.trim()||!newThrowEntry.weekly_count||!newThrowEntry.surface||!newThrowEntry.effort_tier)return
    await supabase.from('throw_volume_entries').insert({
      pitcher_id:selected.id,
      label:newThrowEntry.label.trim(),
      weekly_count:parseFloat(newThrowEntry.weekly_count)||0,
      surface:newThrowEntry.surface,
      effort_tier:newThrowEntry.effort_tier,
    })
    setNewThrowEntry({label:'',weekly_count:'',surface:'',effort_tier:''})
    await refetchThrowEntries()
  }

  const deleteThrowEntry=async(id:string)=>{
    await supabase.from('throw_volume_entries').delete().eq('id',id)
    await refetchThrowEntries()
  }


  const parseOptionalCmjTime=(s:string):number|undefined=>{
    if (!s.trim()) return undefined
    const v=parseTime(s)
    return isNaN(v)?undefined:v
  }

  const calcCoachCMJ=()=>{
    setCmjErr('')
    const bw=parseFloat(cmjForm.bodyweight)
    const st=parseTime(cmjForm.startTime),tt=parseTime(cmjForm.takeoffTime),lt=parseTime(cmjForm.landingTime)
    const bt=parseOptionalCmjTime(cmjForm.bottomTime),sbt=parseOptionalCmjTime(cmjForm.stabilizationTime),ut=parseOptionalCmjTime(cmjForm.uprightTime)
    if (!bw||isNaN(st)||isNaN(tt)||isNaN(lt)){setCmjErr('Check your inputs.');return}
    const ordErr=validateCMJTimestamps({startTime:st,bottomTime:bt,takeoffTime:tt,landingTime:lt,stabilizationTime:sbt,uprightTime:ut})
    if (ordErr){setCmjErr(ordErr);return}
    const massKg=cmjForm.weightUnit==='lbs'?bw*0.453592:bw
    setCmjCalc(calcCMJFn({startTime:st,bottomTime:bt,takeoffTime:tt,landingTime:lt,stabilizationTime:sbt,uprightTime:ut,massKg}))
  }

  const saveCoachCMJ=async()=>{
    if (!cmjCalc||!selected)return
    setCmjSaving(true)
    const bw=parseFloat(cmjForm.bodyweight)
    const massKg=cmjForm.weightUnit==='lbs'?bw*0.453592:bw
    const fps=parseFloat(cmjForm.fps)
    const bt=parseOptionalCmjTime(cmjForm.bottomTime),sbt=parseOptionalCmjTime(cmjForm.stabilizationTime),ut=parseOptionalCmjTime(cmjForm.uprightTime)
    const row={
      pitcher_id:selected.id,test_date:cmjForm.date,bodyweight:bw,weight_unit:cmjForm.weightUnit,
      fps:parseInt(cmjForm.fps),start_frame:Math.round(parseTime(cmjForm.startTime)*fps),
      bottom_frame:bt!=null?Math.round(bt*fps):null,
      takeoff_frame:Math.round(parseTime(cmjForm.takeoffTime)*fps),landing_frame:Math.round(parseTime(cmjForm.landingTime)*fps),
      stabilization_frame:sbt!=null?Math.round(sbt*fps):null,
      upright_frame:ut!=null?Math.round(ut*fps):null,
      flight_time:cmjCalc.flightTime,jump_height_in:cmjCalc.jumpHeightIn,rsi_mod:cmjCalc.rsiMod,
      peak_power_per_kg:cmjCalc.peakPowerPerKg,takeoff_velocity:cmjCalc.takeoffVelocity,
      explosive_index:cmjCalc.explosiveIndex,estimated_velocity:cmjCalc.estimatedVelocity,
      eccentric_duration_sec:cmjCalc.eccentricDurationSec??null,concentric_duration_sec:cmjCalc.concentricDurationSec??null,
      landing_stabilization_sec:cmjCalc.landingStabilizationSec??null,return_to_upright_sec:cmjCalc.returnToUprightSec??null,
      concentric_impulse_ns:cmjCalc.concentricImpulseNs??null,
    }
    if (cmjEditingId){
      await supabase.from('cmj_results').update(row).eq('id',cmjEditingId)
    } else {
      await supabase.from('cmj_results').insert(row)
    }
    const {data}=await supabase.from('cmj_results').select('*').eq('pitcher_id',selected.id).order('test_date',{ascending:false})
    setCmjResults(data||[])
    setCmjSaving(false);setCmjModal(false);setCmjCalc(null);setCmjEditingId(null)
    setCmjForm({date:new Date().toISOString().split('T')[0],bodyweight:'',weightUnit:'lbs',fps:'240',startTime:'',bottomTime:'',takeoffTime:'',landingTime:'',stabilizationTime:'',uprightTime:''})
  }

  const framesToTimeStr=(frame:number,fps:number)=>{
    const seconds=frame/fps
    const mins=Math.floor(seconds/60)
    const secs=seconds-mins*60
    return `${mins}:${secs.toFixed(6)}`
  }

  const openEditCmj=(row:any)=>{
    setCmjErr('');setCmjCalc(null);setCmjEditingId(row.id)
    setCmjForm({
      date:row.test_date,bodyweight:String(row.bodyweight),weightUnit:row.weight_unit,fps:String(row.fps),
      startTime:framesToTimeStr(row.start_frame,row.fps),
      bottomTime:row.bottom_frame!=null?framesToTimeStr(row.bottom_frame,row.fps):'',
      takeoffTime:framesToTimeStr(row.takeoff_frame,row.fps),
      landingTime:framesToTimeStr(row.landing_frame,row.fps),
      stabilizationTime:row.stabilization_frame!=null?framesToTimeStr(row.stabilization_frame,row.fps):'',
      uprightTime:row.upright_frame!=null?framesToTimeStr(row.upright_frame,row.fps):'',
    })
    setCmjModal(true)
  }

  const deleteCmjResult=async(row:any)=>{
    if (!selected)return
    if (!window.confirm(`Delete the CMJ test from ${row.test_date} for ${selected.full_name}? This cannot be undone.`))return
    await supabase.from('cmj_results').delete().eq('id',row.id)
    const {data}=await supabase.from('cmj_results').select('*').eq('pitcher_id',selected.id).order('test_date',{ascending:false})
    setCmjResults(data||[])
  }

  const signOut=async()=>{await supabase.auth.signOut();router.push('/auth/login')}

  // Shared by parseAndImportProgram's validation and buildPrompt's computed-constraints block
  // -- one place that normalizes BUILT_IN_EXERCISES+customExercises into the shape lib/engine
  // expects, not two copies.
  const buildExercisePool=():EngineExercise[]=>{
    const all=[...BUILT_IN_EXERCISES,...customExercises]
    return all.map((e:any)=>({
      id:e.id||e.exercise_id,name:e.name,movement_category:e.movement_category??null,
      equipment_tier:e.equipment_tier??null,deprecated:!!e.deprecated,throwing_phase:e.throwing_phase??null,
    }))
  }

  const parseAndImportProgram=async(text:string)=>{
    if(!program&&!selected) return
    setImportSaving(true)
    const VALID_DAYS=['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']
    const VALID_CATS:string[]=[...CATEGORY_ORDER]

    // Loaded fresh at import time (not from AthleteStatePanel's state, which may not be
    // mounted/loaded for this pitcher) so validation always runs against the current row.
    const {data:athleteStateRow}=selected
      ? await supabase.from('athlete_state').select('*').eq('pitcher_id',selected.id).maybeSingle()
      : {data:null}
    const engineAthleteState:EngineAthleteState={
      equipment_tier:athleteStateRow?.equipment_tier??null,
      throwing_status:athleteStateRow?.throwing_status??null,
      gates_passed:athleteStateRow?.gates_passed??[],
    }
    const allExercises=[...BUILT_IN_EXERCISES,...customExercises]
    const exercisePool:EngineExercise[]=buildExercisePool()

    const lines=text.split('\n').map((l:string)=>l.trim()).filter((l:string)=>l.length>0)
    const newStructured={...structuredDays}
    let currentDay=''
    let added=0
    const skipped:string[]=[]
    for(const line of lines){
      if(VALID_DAYS.includes(line.toUpperCase())){
        currentDay=line.charAt(0).toUpperCase()+line.slice(1).toLowerCase()
        continue
      }
      let parts=line.split('|').map((p:string)=>p.trim())
      // Two accepted layouts: the day on its own header line above a block of
      // "Category | Exercise | Prescription" rows (checked above), or the day repeated inline
      // as the first field of every row ("MONDAY | Category | Exercise | Prescription") --
      // both are real formats a coach pastes in practice. Detect the inline-day shape by its
      // extra leading field rather than requiring one specific layout.
      if(parts.length>=4&&VALID_DAYS.includes(parts[0].toUpperCase())){
        currentDay=parts[0].charAt(0).toUpperCase()+parts[0].slice(1).toLowerCase()
        parts=parts.slice(1)
      }
      // Both of these used to be silent `continue`s -- a paste that failed either check for
      // every single line produced "Added 0 exercises." with nothing else, no way to tell why.
      // Report the actual line content (truncated) so a real failure is diagnosable from the
      // result message alone instead of requiring someone to read this source file.
      if(!currentDay){skipped.push(`No day set yet, ignored: "${line.slice(0,60)}"`);continue}
      if(parts.length<3){skipped.push(`Couldn't split into fields (found ${parts.length} using "|"): "${line.slice(0,60)}"`);continue}
      const [catRaw,exNameRaw,prescription]=parts
      // Superset label, either in an optional 4th field ("A1", "SS A1") or glued to the front of the
      // name ("A1. Goblet Squat"). Anything else in the 4th slot is ignored, as it always was, so
      // older pastes with extra text keep importing. The name is returned clean for the exact match.
      const {name:exName,ss:ssLabel}=splitSupersetLabel(exNameRaw,parts[3])
      // Accept the old "Conditioning" header for backward compatibility with pasted text
      // from before the rename — every exercise that used to live there is Speed/Power now.
      const cat=catRaw==='Conditioning'?'Speed/Power':catRaw
      if(!VALID_CATS.includes(cat)){skipped.push('Bad category: '+catRaw);continue}
      // Two accepted shapes. Sets-and-reps ("3x10 @ RPE 7", "3x10 @ 75%", or "3x10 @ I4") for
      // everything, plus a bare count ("35 @ I4") for Throwing slots only -- a bullpen is a
      // pitch count, not sets and reps, and sets-and-reps was the wrong shape for it. The "@"
      // slot in the SxR form takes an RPE token, a numeric %1RM token, or an I1-I5
      // throwing-intent token, told apart by shape. RPE was added after a real test run showed
      // every RPE-formatted line (the format §4.1/§4.2 actually prescribe) silently losing its
      // load on import -- the regex only ever accepted %1RM or I-level, never RPE.
      const setsRepsMatch=prescription.match(/(\d+)\s*x\s*(\d+)(?:\s*@\s*(RPE\s*\d+|\d+%?|I[1-5]))?/i)
      const bareCountMatch=(!setsRepsMatch&&cat==='Throwing')?prescription.match(/(\d+)\s*@\s*(I[1-5])/i):null
      if(!setsRepsMatch&&!bareCountMatch){skipped.push('Bad prescription: '+prescription);continue}
      let sets:number|null=null,reps:number|null=null,count:number|null=null,load='',intent_level:string|null=null
      if(setsRepsMatch){
        sets=parseInt(setsRepsMatch[1]);reps=parseInt(setsRepsMatch[2])
        const loadToken=setsRepsMatch[3]||''
        const isIntentToken=/^I[1-5]$/i.test(loadToken)
        load=isIntentToken?'':loadToken
        intent_level=isIntentToken?loadToken.toUpperCase():null
      } else if(bareCountMatch){
        count=parseInt(bareCountMatch[1])
        intent_level=bareCountMatch[2].toUpperCase()
      }
      const match=findExerciseByName(allExercises as {name:string,aliases?:string[]}[],exName) as any
      if(!match){skipped.push('Not in library: '+exName);continue}

      // Engine validation -- reject into the same skipped[]/reported-reason mechanism as the
      // checks above, not a separate silent-failure path. Order matters a little: deprecated
      // and equipment come before the gate/intent checks since they're the cheaper, more
      // fundamental "can this exercise be assigned at all" questions.
      const slot:EngineSlot={
        day:currentDay,category:cat,
        exercise:{id:match.id||match.exercise_id,name:match.name,movement_category:match.movement_category??null,equipment_tier:match.equipment_tier??null,deprecated:!!match.deprecated,throwing_phase:match.throwing_phase??null},
        intent_level,
      }
      const deprecatedCheck=checkDeprecated(engineAthleteState,slot)
      if(!deprecatedCheck.ok){skipped.push(`${exName}: ${deprecatedCheck.reason}`);continue}
      const equipmentCheck=checkEquipmentTier(engineAthleteState,slot,exercisePool)
      if(!equipmentCheck.ok){skipped.push(`${exName}: ${equipmentCheck.reason}${equipmentCheck.suggestion?' '+equipmentCheck.suggestion:''}`);continue}
      const gateCheck=checkGateRequirement(engineAthleteState,slot)
      if(!gateCheck.ok){skipped.push(`${exName}: ${gateCheck.reason}`);continue}
      const intentCheck=checkThrowingIntent(engineAthleteState,slot)
      if(!intentCheck.ok){skipped.push(`${exName}: ${intentCheck.reason}`);continue}

      const key=currentDay+'___'+cat
      const current=newStructured[key]||[]
      newStructured[key]=[...current,{id:match.id||match.exercise_id,name:match.name,sets,reps,count,load,notes:'',cns:match.cns||'',intent_level,description:match.description||'',...(ssLabel?{ss:ssLabel}:{})}]
      added++
    }

    // Week-level warning, not a per-line rejection -- computed once over the final merged
    // week, surfaced separately from the skipped-line summary below.
    const cnsWarnings=checkCNSAdjacency(
      DAYS.map(day=>({day,exercises:CATEGORIES.flatMap(c=>newStructured[`${day}___${c.key}`]||[])})),
      DAYS,
    )

    await saveProgram(newStructured,cellNotes)
    setStructuredDays(newStructured)
    setImportSaving(false)
    setImportText('')
    // Full list, not just the first 3 -- a paste is a bounded, human-typed week (dozens of
    // lines at most), and truncating the one piece of diagnostic output this feature has was
    // actively hiding information a coach needs to fix their own paste.
    const skippedMsg=skipped.length>0?' Skipped '+skipped.length+': '+skipped.map(humanizeReason).join(', ')+'.':''
    // Advisory only -- this never blocks or removes anything already added above, unlike every
    // skipped[] reason, which is a real rejection.
    const warnMsg=cnsWarnings.length>0?' ⚠ High-CNS days back to back: '+cnsWarnings.map(w=>`${w.day1}/${w.day2}`).join(', ')+'.':''
    setImportResult('Added '+added+' exercise'+(added!==1?'s':'')+'.'+skippedMsg+warnMsg)
  }

  const isCurrentWeek=viewingWeekOf===currentWeekOf()

  const saveProgram=async(structured:any,notes:any)=>{
    if (!selected)return
    if (!isCurrentWeek){alert('This is a past week — read-only. Jump to the current week to make changes.');return}
    if (program){
      const patch:any={structured_days:structured,days:notes}
      // First real edit on a carried-forward, never-touched row clears the ledger exclusion --
      // see lib/engine/athleteConstraints.ts. Every OTHER edit path in this file routes through
      // saveProgram, so this is the one place that needs to catch it.
      if (program.carried_forward&&!program.first_edited_at) patch.first_edited_at=new Date().toISOString()
      await supabase.from('programs').update(patch).eq('id',program.id)
      setProgram((p:any)=>({...p,...patch}))
    } else {
      const {data}=await supabase.from('programs').insert({
        pitcher_id:selected.id,week_of:viewingWeekOf,structured_days:structured,days:notes,
        carried_forward:false,first_edited_at:new Date().toISOString(),created_via:'direct',
      }).select().single()
      if (data){setProgram(data)}
    }
  }

  const saveVideo=async(exerciseId:string,url:string)=>{
    if (!url.trim())return
    await supabase.from('exercise_videos').upsert({exercise_id:exerciseId,video_url:url.trim()},{onConflict:'exercise_id'})
    setExerciseVideos(prev=>({...prev,[exerciseId]:url.trim()}))
    setVideoSaved(true);setTimeout(()=>setVideoSaved(false),2000)
  }

  const saveCustomExercise=async()=>{
    if (!customForm.name.trim()||!customForm.pattern.trim())return
    setCustomSaving(true)
    const exercise_id=`custom_${Date.now()}`
    const {data}=await supabase.from('custom_exercises').insert({
      exercise_id,name:customForm.name.trim(),pattern:customForm.pattern.trim(),
      category:customForm.category,cns:customForm.cns,description:customForm.description.trim(),
      ground_contacts_per_rep:customForm.ground_contacts_per_rep?parseInt(customForm.ground_contacts_per_rep):null,
    }).select().single()
    if (data){setCustomExercises(prev=>[...prev,{...data,id:data.exercise_id}]);setCustomForm(BLANK_CUSTOM);setShowCustomForm(false)}
    setCustomSaving(false)
  }

  const CNS_VALUES=['High','Moderate','Low']

  const bulkImportExercises=async(text:string)=>{
    setExerciseImportSaving(true)
    const categoryValues:string[]=CATEGORIES.map(c=>c.key)
    const existingNames=new Set(EXERCISE_DB.map((e:any)=>e.name.toLowerCase()))
    const seenThisBatch=new Set<string>()
    const flagged:string[]=[]
    const rows:{exercise_id:string,name:string,pattern:string,category:string,cns:string,description:string}[]=[]
    const lines=text.split('\n').map(l=>l.trim()).filter(l=>l.length>0)
    lines.forEach((raw,i)=>{
      const parts=raw.split('|').map(p=>p.trim())
      if (parts.length<4){flagged.push(`"${raw}" — expected at least 4 fields: Name | Category | Pattern | CNS | Description`);return}
      const [name,category,pattern,cns,description]=parts
      if (!name){flagged.push(`"${raw}" — missing name`);return}
      if (!pattern){flagged.push(`"${name||raw}" — missing pattern`);return}
      if (!categoryValues.includes(category)){flagged.push(`"${name}" — unknown category "${category}" (must be one of: ${categoryValues.join(', ')})`);return}
      if (!CNS_VALUES.includes(cns)){flagged.push(`"${name}" — unknown CNS "${cns}" (must be High, Moderate, or Low)`);return}
      const key=name.toLowerCase()
      if (existingNames.has(key)){flagged.push(`"${name}" — an exercise with this name already exists, skipped`);return}
      if (seenThisBatch.has(key)){flagged.push(`"${name}" — duplicate within this paste, only the first was kept`);return}
      seenThisBatch.add(key)
      rows.push({exercise_id:`custom_${Date.now()}_${i}`,name,pattern,category,cns,description:description||''})
    })
    let added=0
    if (rows.length>0){
      const {data,error}=await supabase.from('custom_exercises').insert(rows).select()
      if (error){flagged.push(`Save failed: ${error.message}`)}
      else if (data){setCustomExercises(prev=>[...prev,...data.map((d:any)=>({...d,id:d.exercise_id}))]);added=data.length}
    }
    setExerciseImportSaving(false)
    const flaggedMsg=flagged.length>0?` Flagged ${flagged.length}: ${flagged.slice(0,6).join('; ')}${flagged.length>6?'…':''}.`:''
    setExerciseImportResult(`${flagged.length===0?'✅':'⚠️'} Added ${added} exercise${added!==1?'s':''}.${flaggedMsg}`)
    if (added>0&&flagged.length===0)setExerciseImportText('')
  }

  // One-time repair for programs saved before descriptions were persisted into program items
  // (see confirmAddExercise/copyExerciseToPitcher/parseAndImportProgram) -- fills in any exercise
  // that's missing a description but has one in the current library, by exact id match. Never
  // overwrites a description that's already present. Safe to run more than once: a second run
  // finds nothing left to fill and reports 0 touched. Runs under the coach's own session via the
  // regular client, not a service key -- "programs coach update" RLS policy already allows a
  // coach to update any pitcher's row (see sql/rls_pitcher_isolation.sql).
  const backfillExerciseDescriptions=async()=>{
    if (!window.confirm('Fill in missing exercise descriptions across every pitcher\'s saved programs? This only adds a description where one is currently blank -- it never changes sets/reps/load/notes or overwrites an existing description.')) return
    setBackfillRunning(true)
    setBackfillResult(null)
    const descById=new Map<string,string>()
    EXERCISE_DB.forEach(e=>{ if (e.description) descById.set(e.id,e.description) })
    const {data:programs,error:fetchErr}=await supabase.from('programs').select('id,structured_days')
    if (fetchErr||!programs){setBackfillResult(`❌ Could not load programs: ${fetchErr?.message||'unknown error'}`);setBackfillRunning(false);return}
    let programsTouched=0,itemsUpdated=0,failed=0
    for (const prog of programs){
      if (!prog.structured_days) continue
      let changed=false
      const updated:Record<string,unknown>={}
      for (const [key,items] of Object.entries(prog.structured_days as Record<string,unknown>)){
        if (!Array.isArray(items)){updated[key]=items;continue}
        updated[key]=items.map((item)=>{
          if ((!item.description||item.description==='')&&item.id&&descById.has(item.id)){
            changed=true;itemsUpdated++
            return {...item,description:descById.get(item.id)}
          }
          return item
        })
      }
      if (changed){
        const {error:updErr}=await supabase.from('programs').update({structured_days:updated}).eq('id',prog.id)
        if (updErr){failed++} else {programsTouched++}
      }
    }
    setBackfillRunning(false)
    setBackfillResult(`${failed>0?'⚠️':'✅'} Filled in ${itemsUpdated} description${itemsUpdated!==1?'s':''} across ${programsTouched} program${programsTouched!==1?'s':''}.${failed>0?` ${failed} program${failed!==1?'s':''} failed to save -- rerun to retry just those.`:''}`)
  }

  const deleteCustomExercise=async(exercise_id:string)=>{
    await supabase.from('custom_exercises').delete().eq('exercise_id',exercise_id)
    setCustomExercises(prev=>prev.filter((e:any)=>e.exercise_id!==exercise_id))
  }

  const startEdit=(ex:any)=>{
    setEditingExercise(ex)
    setEditForm({name:ex.name,category:ex.category,cns:ex.cns,pattern:ex.pattern,description:ex.description||''})
  }

  const saveEdit=async()=>{
    if (!editingExercise||!editForm)return
    setEditSaving(true)
    const isCustom=editingExercise.id.startsWith('custom_')
    if (isCustom){
      await supabase.from('custom_exercises').update({
        name:editForm.name,category:editForm.category,cns:editForm.cns,
        pattern:editForm.pattern,description:editForm.description
      }).eq('exercise_id',editingExercise.id)
      setCustomExercises(prev=>prev.map((e:any)=>e.id===editingExercise.id?{...e,...editForm}:e))
    } else {
      await supabase.from('exercise_overrides').upsert({
        exercise_id:editingExercise.id,name:editForm.name,category:editForm.category,
        cns:editForm.cns,pattern:editForm.pattern,description:editForm.description
      },{onConflict:'exercise_id'})
      setOverrides(prev=>({...prev,[editingExercise.id]:editForm}))
    }
    setEditingExercise(null);setEditForm(null);setEditSaving(false)
  }

  const openPicker=(day:string,cat:string,editItem?:{idx:number,ex:any})=>{
    setPickerCell({day,cat});setPickerSearch('');setPickerCNS('All');setPickerCat(cat)
    setVideoSaved(false);setShowCustomForm(false);setAddError('')
    if (editItem){
      const ex=EXERCISE_DB.find(e=>e.id===editItem.ex.id)||editItem.ex
      setAddForm({exercise:ex,sets:String(editItem.ex.sets),reps:String(editItem.ex.reps),load:editItem.ex.load||'',notes:editItem.ex.notes||'',ss:editItem.ex.ss||''})
      setVideoInput(exerciseVideos[editItem.ex.id]||'')
      setEditingProgramItem({key:`${day}___${cat}`,idx:editItem.idx})
    } else {
      setAddForm(null);setVideoInput('');setEditingProgramItem(null)
    }
    setShowPicker(true)
  }

  const confirmAddExercise=async()=>{
    if (!addForm||!pickerCell||!selected)return
    if (!isCurrentWeek){alert('This is a past week — read-only. Jump to the current week to make changes.');return}
    setAddError('')
    const {exercise,sets,reps,load,notes:exNotes,ss:ssRaw}=addForm
    const ssLabel=parseSupersetLabel(ssRaw)
    if((ssRaw||'').trim()&&!ssLabel){setAddError('Superset label should look like A1, A2, B1.');return}

    // Step F: the picker was the one place an exercise could reach a program without running
    // the same structural checks parseAndImportProgram already applies to a bulk paste. Mirrors
    // that function's pattern exactly -- fresh athlete_state fetch (not AthleteStatePanel's
    // state, which may not be mounted for this pitcher), same four checks, same engine
    // functions. Blocks the save on failure rather than silently letting it through.
    const {data:athleteStateRow}=await supabase.from('athlete_state').select('*').eq('pitcher_id',selected.id).maybeSingle()
    const engineAthleteState:EngineAthleteState={
      equipment_tier:athleteStateRow?.equipment_tier??null,
      throwing_status:athleteStateRow?.throwing_status??null,
      gates_passed:athleteStateRow?.gates_passed??[],
    }
    const exercisePool:EngineExercise[]=buildExercisePool()
    const slot:EngineSlot={
      day:pickerCell.day,category:pickerCell.cat,
      exercise:{
        id:exercise.id||exercise.exercise_id,name:exercise.name,
        movement_category:exercise.movement_category??null,equipment_tier:exercise.equipment_tier??null,
        deprecated:!!exercise.deprecated,throwing_phase:exercise.throwing_phase??null,
      },
    }
    const deprecatedCheck=checkDeprecated(engineAthleteState,slot)
    if(!deprecatedCheck.ok){setAddError(humanizeReason(deprecatedCheck.reason));return}
    const equipmentCheck=checkEquipmentTier(engineAthleteState,slot,exercisePool)
    if(!equipmentCheck.ok){setAddError(humanizeReason(equipmentCheck.reason+(equipmentCheck.suggestion?' '+equipmentCheck.suggestion:'')));return}
    const gateCheck=checkGateRequirement(engineAthleteState,slot)
    if(!gateCheck.ok){setAddError(humanizeReason(gateCheck.reason));return}
    const intentCheck=checkThrowingIntent(engineAthleteState,slot)
    if(!intentCheck.ok){setAddError(humanizeReason(intentCheck.reason));return}

    if (videoInput.trim()&&!exerciseVideos[exercise.id])await saveVideo(exercise.id,videoInput)
    const newItem={id:exercise.id,name:exercise.name,sets:parseInt(sets)||0,reps:parseInt(reps)||0,load:load||'',notes:exNotes||'',cns:exercise.cns,category:exercise.category,pattern:exercise.pattern,description:exercise.description||'',...(ssLabel?{ss:ssLabel}:{})}
    let newStructured:any
    if (editingProgramItem){
      const list=[...(structuredDays[editingProgramItem.key]||[])]
      list[editingProgramItem.idx]=newItem
      newStructured={...structuredDays,[editingProgramItem.key]:list}
    } else {
      const key=`${pickerCell.day}___${pickerCell.cat}`
      const current=structuredDays[key]||[]
      newStructured={...structuredDays,[key]:[...current,newItem]}
    }
    setStructuredDays(newStructured)
    await saveProgram(newStructured,cellNotes)
    setAddForm(null);setShowPicker(false);setEditingProgramItem(null)
  }

  const copyExerciseToPitcher=async(ex:any,targetPitcher:any,day:string,cat:string)=>{
    if(!targetPitcher||!day||!cat) return
    setCopySaving(true)
    // THIS WEEK's row for the target, explicitly -- never "latest." This is a real edit
    // happening right now, so any row it touches or creates is never carried_forward.
    const weekOf=currentWeekOf()
    const {data:prog}=await supabase.from('programs').select('*').eq('pitcher_id',targetPitcher.id).eq('week_of',weekOf).maybeSingle()
    const key=`${day}___${cat}`
    const newItem={id:ex.id,name:ex.name,sets:ex.sets,reps:ex.reps,load:ex.load||'',notes:ex.notes||'',cns:ex.cns||'',description:ex.description||''}
    if (prog){
      const current=prog.structured_days?.[key]||[]
      const updated={...prog.structured_days,[key]:[...current,newItem]}
      const patch:any={structured_days:updated}
      if (prog.carried_forward&&!prog.first_edited_at) patch.first_edited_at=new Date().toISOString()
      await supabase.from('programs').update(patch).eq('id',prog.id)
    } else {
      await supabase.from('programs').insert({
        pitcher_id:targetPitcher.id,week_of:weekOf,structured_days:{[key]:[newItem]},days:{},
        carried_forward:false,first_edited_at:new Date().toISOString(),created_via:'copy',
      })
    }
    setCopySaving(false)
    setCopyModal(null)
    setCopyToPitcher(null)
    setCopyToDay('')
    setCopyToCat('')
    alert(`✅ Copied to ${targetPitcher.name}`)
  }

  const removeExercise=async(key:string,idx:number)=>{
    if (!isCurrentWeek){alert('This is a past week — read-only. Jump to the current week to make changes.');return}
    const updated={...structuredDays,[key]:(structuredDays[key]||[]).filter((_:any,i:number)=>i!==idx)}
    setStructuredDays(updated);await saveProgram(updated,cellNotes)
  }

  // Reorder helpers. Moves stay inside one day: an exercise can be reordered within its section or
  // dropped into another section of the SAME day. Moving to another section drops its superset
  // label (a superset only exists inside one section), the rest of the exercise is untouched.
  const [drag,setDrag]=useState<{key:string,idx:number}|null>(null)
  const [dragOverKey,setDragOverKey]=useState<string|null>(null)
  const dayOfKey=(k:string)=>k.split('___')[0]
  // Set on the next tick: changing the page inside the dragstart event itself makes some browsers cancel the drag.
  const startDrag=(key:string,idx:number)=>{setTimeout(()=>setDrag({key,idx}),0)}
  const dragDay=()=>drag?dayOfKey(drag.key):null
  const endDrag=()=>{setDrag(null);setDragOverKey(null)}
  const takeDrag=()=>{const s=drag;setDrag(null);setDragOverKey(null);return s}
  const moveExercise=async(fromKey:string,fromIdx:number,toKey:string,toIdx:number)=>{
    if (!isCurrentWeek) return
    if (dayOfKey(fromKey)!==dayOfKey(toKey)) return
    const src=[...(structuredDays[fromKey]||[])]
    const item=src[fromIdx]
    if (!item) return
    const next={...structuredDays}
    if (fromKey===toKey){
      src.splice(fromIdx,1)
      const insertAt=Math.max(0,Math.min(src.length,fromIdx<toIdx?toIdx-1:toIdx))
      if (insertAt===fromIdx) return
      src.splice(insertAt,0,item)
      next[fromKey]=src
    } else {
      src.splice(fromIdx,1)
      const dest=[...(structuredDays[toKey]||[])]
      const {ss:_dropped,...rest}=item
      void _dropped
      dest.splice(Math.max(0,Math.min(dest.length,toIdx)),0,rest)
      next[fromKey]=src
      next[toKey]=dest
    }
    setStructuredDays(next)
    await saveProgram(next,cellNotes)
  }
  // Up/down arrow: step one place through the order the coach SEES (supersets shown together).
  // Two exercises in the same superset swap their A1/A2 labels instead of their list positions.
  const nudgeExercise=async(key:string,rawIdx:number,dir:-1|1)=>{
    if (!isCurrentWeek) return
    const list=[...(structuredDays[key]||[])]
    const order=displayOrder<{ss?:string|null}>(list)
    const p=order.findIndex(e=>e.idx===rawIdx)
    const q=p+dir
    if (p<0||q<0||q>=order.length) return
    const a=order[p],b=order[q]
    if (a.group&&a.group===b.group){
      const tmp=list[a.idx].ss
      list[a.idx]={...list[a.idx],ss:list[b.idx].ss}
      list[b.idx]={...list[b.idx],ss:tmp}
    } else {
      const tmp=list[a.idx]
      list[a.idx]=list[b.idx]
      list[b.idx]=tmp
    }
    const next={...structuredDays,[key]:list}
    setStructuredDays(next)
    await saveProgram(next,cellNotes)
  }

  const clearWeek=async()=>{
    if (!program)return
    if (!isCurrentWeek){alert('This is a past week — read-only. Jump to the current week to make changes.');return}
    if (!window.confirm(`Clear all exercises for ${selected?.full_name||'this pitcher'}'s current week? This cannot be undone.`))return
    setStructuredDays({});setCellNotes({})
    await saveProgram({},{})
  }

  const updateCellNote=async(day:string,cat:string,val:string)=>{
    if (!isCurrentWeek){alert('This is a past week — read-only. Jump to the current week to make changes.');return}
    const key=`${day}___${cat}`;const updated={...cellNotes,[key]:val}
    setCellNotes(updated);await saveProgram(structuredDays,updated)
  }

  const buildPrompt=async(coachNote:string='')=>{
    const lastPitchSession=logs.find((l:any)=>l.pitch_count!=null)||null
    const restOwed=lastPitchSession?daysUntilClearToThrow(lastPitchSession.pitch_count,lastPitchSession.log_date):0
    const lastCMJ=cmjResults[0]
    const {classification}=classifyCMJ(lastCMJ)
    const rule=recommendationRules.find(r=>r.classification===classification)
    const recentLogs=logs.slice(0,7)

    // Computed, not narrative -- athlete_state/throw_log/cmj_results/the exercise library run
    // through lib/engine/athleteConstraints.ts, never the principles text.
    const constraints=selected?await computeAthleteConstraints(supabase,selected.id,buildExercisePool()):null
    const constraintsBlock=constraints?renderAthleteConstraintsBlock(constraints):'COMPUTED CONSTRAINTS — no pitcher selected.'

    // Last week's actual prescribed program relative to the week being written. buildPrompt
    // always writes "next week" relative to today, so "last week" for that purpose is the
    // CURRENT week (currentWeekOf()), not the week before it -- fetching addWeeks(-1) was an
    // off-by-one that showed "None on record" even when this week had a real written program,
    // confirmed against a real pitcher (Austin Mora, 2026-09-26 test run).
    const {data:lastWeekRow}=await supabase.from('programs').select('structured_days')
      .eq('pitcher_id',selected?.id).eq('week_of',currentWeekOf()).maybeSingle()
    const lastWeekSerialized=lastWeekRow?.structured_days?serializeWeek(lastWeekRow.structured_days):''

    // Real exercise names only -- grounds the AI against BUILT_IN_EXERCISES + custom_exercises
    // instead of it inventing plausible-sounding names from the principles doc's example lists
    // (§9.2 names categories and a few examples per tier, not the full real library). A real
    // test run invented "Front Squat", "Zone 2 Bike", and "Rower Intervals" -- none exist in
    // the library, so all three would silently fail parseAndImportProgram's exact-name match
    // and get skipped on paste. Grouped by the exercise's own `category` field (the same
    // Pre-Throwing/Throwing/Post-Throwing/Speed-Power/Main/Accessory/Recovery categories the
    // program itself uses) so the AI can pick a real name for the slot it's already writing.
    const allExercisesForPrompt=[...BUILT_IN_EXERCISES,...customExercises].filter((e:any)=>!e.deprecated)
    const exerciseLibraryBlock=CATEGORY_ORDER.map(cat=>{
      const names=allExercisesForPrompt.filter((e:any)=>e.category===cat).map((e:any)=>e.name).sort()
      return names.length>0?`${cat}: ${names.join(', ')}`:null
    }).filter(Boolean).join('\n')

    // Full principles document, every section, every time -- no tag-based selection or char
    // budget. The doc is ~88,000 chars, comfortably within any modern model's context window,
    // and selective inclusion produced the same silent-drop bug twice (most recently 56,466
    // always-included chars against a 40,000 budget, meaning zero situational sections could
    // ever fit). The computed constraints block above already tells the AI which parts of the
    // document apply to this athlete right now -- it doesn't need sections pre-filtered on its
    // behalf. Fetched fresh at click-time (not from page-level state) so an edit made moments
    // ago in the Principles tab is guaranteed to be reflected here.
    const {data:sectionRows}=await supabase.from('principles_sections').select('*')
    const sections=(sectionRows||[]) as PrinciplesSection[]
    const bundle=bundleAllPrinciples(sections)
    const principlesBlock=formatPrinciplesForPrompt(bundle)

    // "So I can see what the AI was actually given" -- logged to console for detail, and
    // surfaced as a short visible line next to the Claude button (see render below).
    console.log('[buildPrompt] principles sections sent:',bundle.sections.length,'~',bundle.totalChars,'chars')
    console.log('[buildPrompt] computed constraints:',constraints)
    setPromptSectionSummary(summarizePrinciples(bundle))

    // One-time context handed over at click-time, not logged anywhere -- the fix for this
    // prompt otherwise having no memory of anything Davis knows but hasn't (and won't) put
    // into structured fields. Deliberately not persisted; see the modal that collects it.
    const notePrefix=coachNote.trim()
      ?`COACH'S NOTE — recency context not captured elsewhere:\n${coachNote.trim()}\n\n`
      :''

    const prompt=`${notePrefix}You are helping Coach Salzman write a weekly training program for pitcher ${selected?.full_name}.

PITCHER DATA:
- Avg Velocity: ${selected?.avg_velocity||'—'} mph
- Weekly Pitches: ${selected?.weekly_pitches||'—'} | HE Throws: ${selected?.weekly_high_effort||'—'}
- Last Outing: ${lastPitchSession?`${lastPitchSession.pitch_count} pitches on ${lastPitchSession.log_date} (Pitch Smart: ${restDaysRequired(lastPitchSession.pitch_count)} day(s) rest, ${restOwed} still owed)`:'No pitch count logged'}
${lastCMJ?`- CMJ: Jump ${lastCMJ.jump_height_in?.toFixed(1)}in | RSImod ${lastCMJ.rsi_mod?.toFixed(2)} | PP/kg ${lastCMJ.peak_power_per_kg?.toFixed(1)} W/kg`:'- No CMJ data'}
- Neuro Classification: ${classification}
${rule?`- Training Emphasis: ${rule.emphasis} | Load Range: ${rule.load_range}`:''}

RECENT LOGS:
${recentLogs.map((l:any)=>`  ${l.log_date}: vel=${l.velocity||'—'}mph, feeling=${l.feeling||'—'}/10, soreness=[${(l.soreness||[]).join(',')||'none'}]`).join('\n')||'  None.'}

${constraintsBlock}

LAST WEEK'S PROGRAM:
${lastWeekSerialized||'None on record.'}

EXERCISE LIBRARY (use only these exact names — do not invent a name that isn't here; if nothing fits, say so instead of guessing, and it can be added to the library):
${exerciseLibraryBlock||'No exercises available.'}

TRAINING PRINCIPLES (${bundle.sections.length} section(s), ~${bundle.totalChars.toLocaleString()} chars):
${principlesBlock||'No principles sections yet.'}

Write next week's program by day and category (Pre-Throwing, Throwing, Post-Throwing, Speed/Power, Main Exercises, Accessory, Recovery), using only exercise names from the EXERCISE LIBRARY above. Format lifting lines as "Exercise Name SxR @ RPE X" (a percentage instead only when a real 1RM is on file). Format throwing lines as "Exercise Name SxR @ I-level" (e.g. "@ I2"). Format speed-limited/ballistic Speed-Power lines (jumps, throws) as "Exercise Name SxR @ X%" using the bodyweight-percentage load bands from the load-by-exercise-class table. When two or more exercises are done back to back as a superset, write each as its own line and add a fourth field with a letter and a number: the same letter for every exercise in the superset, numbered in the order they are done, e.g. "Main Exercises | Goblet Squat | 3x8 @ RPE 7 | A1" followed by "Main Exercises | Band Pull-Apart | 3x15 | A2". Keep a superset's exercises in the same day and category. Exercises that are not in a superset get no fourth field. Do not repeat the same primary exercise in the same slot two weeks running unless you are progressing its load or intent — compare against last week's program above. If you move which day carries which session type away from the relevant week template (e.g. moving which days are high-CNS or which days carry throwing), say why in a coach note — don't rearrange it silently.`
    navigator.clipboard.writeText(prompt).catch(()=>{})
    window.open('https://claude.ai','_blank')
    alert('Prompt copied! Paste into Claude.')
  }

  const copyWeekToClipboard=async()=>{
    const text=serializeWeek(structuredDays)
    if(!text){alert('No exercises in this program yet.');return}
    try{
      await navigator.clipboard.writeText(text)
      setCopySuccess(true)
      setTimeout(()=>setCopySuccess(false),2000)
    }catch{
      alert('Copy failed — clipboard access blocked.')
    }
  }

  // Returns both the exercise shortlist AND the rule's own explanation of why that work
  // helps this specific test/flag — every recommendation surface in the app (CMJ, Mobility,
  // Arm Care, Benchmarks, Power Tests) shows both, not just the exercise list on its own.
  const getRecommendation=(classification:string):{exercises:any[],notes:string|null}=>{
    const rule=recommendationRules.find(r=>r.classification===classification)
    if (!rule) return {exercises:[],notes:null}
    const preferredCats:string[]=rule.preferred_categories||[]
    const preferredPatterns:string[]=rule.preferred_patterns||[]
    const exercises=EXERCISE_DB.filter(ex=>!ex.deprecated&&(preferredCats.includes(ex.category)||preferredPatterns.includes(ex.pattern))).slice(0,6)
    return {exercises, notes:rule.notes||null}
  }

  // Deprecated exercises (Task 1: traditional Olympic lifts, replaced by weighted jumps) are
  // excluded from both pickers below and from getRecommendation's suggestions above -- but NOT
  // from EXERCISE_DB itself, so existing program rows that already reference one (by id lookup,
  // e.g. the ground-contacts lookup or the edit-item modal) keep resolving correctly.
  const filteredExercises=useMemo(()=>EXERCISE_DB.filter(ex=>{
    if (ex.deprecated) return false
    const q=pickerSearch.toLowerCase()
    if (q&&!ex.name.toLowerCase().includes(q)&&!ex.pattern.toLowerCase().includes(q))return false
    if (pickerCNS!=='All'&&ex.cns!==pickerCNS)return false
    if (pickerCat!=='All'&&ex.category!==pickerCat)return false
    return true
  }),[EXERCISE_DB,pickerSearch,pickerCNS,pickerCat])

  const filteredLibrary=useMemo(()=>EXERCISE_DB.filter(ex=>{
    if (ex.deprecated) return false
    const q=libSearch.toLowerCase()
    if (q&&!ex.name.toLowerCase().includes(q)&&!ex.pattern.toLowerCase().includes(q))return false
    if (libCat!=='All'&&ex.category!==libCat)return false
    return true
  }),[EXERCISE_DB,libSearch,libCat])

  if (loading)return <div style={{minHeight:'100vh',background:C.bg,display:'flex',alignItems:'center',justifyContent:'center',color:C.textMuted,fontFamily:'system-ui'}}>Loading...</div>

  const S={
    header:{background:C.bg2,borderBottom:`1px solid ${C.border}`,padding:'0 20px',display:'flex',alignItems:'center',justifyContent:'space-between',height:56,fontFamily:'system-ui'},
    sidebar:{width:220,background:C.bg2,borderRight:`1px solid ${C.border}`,overflowY:'auto' as const,flexShrink:0},
    main:{flex:1,overflowY:'auto' as const,background:C.bg,padding:20,fontFamily:'system-ui'},
    card:{background:C.bg2,border:`1px solid ${C.border}`,borderRadius:10,padding:'16px 18px',marginBottom:12},
    input:{width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'8px 12px',fontSize:13,color:C.text,boxSizing:'border-box' as const,outline:'none'},
    btn:(v='primary')=>({background:v==='gold'?C.gold:C.bg3,color:v==='gold'?C.bg:C.text,border:`1px solid ${v==='gold'?C.gold:C.border}`,borderRadius:6,padding:'7px 14px',fontSize:12,fontWeight:v==='gold'?700:500 as const,cursor:'pointer'}),
    tab:(a:boolean)=>({padding:'6px 12px',fontSize:11,fontWeight:a?700:400 as const,background:a?C.gold:C.bg3,color:a?C.bg:C.textMuted,border:`1px solid ${a?C.gold:C.border}`,borderRadius:6,cursor:'pointer',textTransform:'uppercase' as const,letterSpacing:'0.5px'}),
  }

  return(
    <div style={{fontFamily:'system-ui,-apple-system,sans-serif',background:C.bg,minHeight:'100vh',color:C.text}}>
      <header style={S.header}>
        <div style={{display:'flex',alignItems:'center',gap:10}}>
          <div style={{width:32,height:32,background:`linear-gradient(135deg,${C.gold},${C.goldDim})`,borderRadius:8,display:'flex',alignItems:'center',justifyContent:'center',fontSize:16}}>⚾</div>
          <div>
            <div style={{fontSize:15,fontWeight:700,color:C.white,letterSpacing:'-0.3px'}}>SALZMAN BASEBALL</div>
            <div style={{fontSize:10,color:C.gold,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Coach Dashboard</div>
          </div>
        </div>
        <div style={{display:'flex',gap:8,alignItems:'center'}}>
          {/* The view key stays 'adherence' (it is only a state value); the button shows "LAST LOGIN". */}
          {['roster','adherence','library'].map(v=>(
            <button key={v} onClick={()=>{setView(v);setSelected(null)}} style={{...S.btn(),background:view===v?C.goldBg:'transparent',color:view===v?C.gold:C.textMuted,border:`1px solid ${view===v?C.goldDim:'transparent'}`,fontSize:11,padding:'5px 12px'}}>{(v==='adherence'?'last login':v).toUpperCase()}</button>
          ))}
          <button onClick={()=>router.push('/social')} style={{...S.btn(),background:'transparent',color:C.textMuted,border:'1px solid transparent',fontSize:11,padding:'5px 12px'}}>SOCIAL</button>
          <button onClick={signOut} style={{...S.btn(),fontSize:11,padding:'5px 12px',color:C.textMuted}}>Sign Out</button>
        </div>
      </header>

      <div style={{display:'flex',height:'calc(100vh - 56px)'}}>
        <aside style={S.sidebar}>
          <div style={{padding:'10px 14px 6px',fontSize:10,color:C.textDim,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px'}}>Roster · {pitchers.length}</div>
          {pitchers.map(p=>(
            <div key={p.id} onClick={()=>selectPitcher(p)} style={{padding:'9px 14px',cursor:'pointer',background:selected?.id===p.id?C.bg3:'transparent',borderLeft:`2px solid ${selected?.id===p.id?C.gold:'transparent'}`,display:'flex',alignItems:'center',gap:10}}>
              <Avatar name={p.full_name||'?'} size={26}/>
              <div style={{minWidth:0}}>
                <div style={{fontSize:13,fontWeight:500,color:selected?.id===p.id?C.white:C.textMuted,whiteSpace:'nowrap' as const,overflow:'hidden',textOverflow:'ellipsis'}}>{p.full_name}</div>
                <div style={{fontSize:10,color:C.textDim}}>{p.avg_velocity?`${p.avg_velocity} mph`:'no data'}</div>
              </div>
            </div>
          ))}
          {pitchers.length===0&&<div style={{padding:'12px 14px',fontSize:12,color:C.textDim}}>No pitchers yet.</div>}
        </aside>

        <main style={S.main}>
          {view==='roster'&&!selected&&(
            <div style={{textAlign:'center',marginTop:80}}>
              <div style={{fontSize:48,marginBottom:16}}>⚾</div>
              <div style={{fontSize:20,fontWeight:700,color:C.white,marginBottom:8}}>SELECT A PITCHER</div>
              <div style={{fontSize:13,color:C.textMuted}}>Choose from the roster on the left.</div>
            </div>
          )}

          {view==='roster'&&selected&&(()=>{
            const latestCMJ=cmjResults[0]||null
            const {classification,jumpTier,ppTier,rsiTier}=classifyCMJ(latestCMJ)
            const classCol=CLASS_COLORS[classification]||CLASS_COLORS['No Data']
            const rule=recommendationRules.find(r=>r.classification===classification)
            const cmjRecommendation=getRecommendation(classification)

            return(
            <div>
              <div style={{display:'flex',alignItems:'center',gap:16,marginBottom:20,paddingBottom:16,borderBottom:`1px solid ${C.border}`,flexWrap:'wrap' as const}}>
                <Avatar name={selected.full_name||'?'} size={48}/>
                <div style={{flex:1}}>
                  <div style={{fontSize:20,fontWeight:700,color:C.white}}>{selected.full_name?.toUpperCase()}</div>
                  <div style={{display:'flex',alignItems:'center',gap:8,marginTop:2}}>
                    <div style={{fontSize:11,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'1px'}}>Pitcher · Salzman Baseball</div>
                  </div>
                </div>
                <div style={{display:'flex',gap:8,alignItems:'center'}}>
                  <div style={{background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'10px 14px',textAlign:'center'}}>
                    <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Velocity</div>
                    <div style={{fontSize:20,fontWeight:700,color:C.white}}>{getEffectiveVelocity(selected,cmjResults)||'—'}<span style={{fontSize:11,color:C.textMuted}}> mph</span></div>
                  </div>
                  <div style={{background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'10px 14px',textAlign:'center'}}>
                    <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Readiness</div>
                    <div style={{fontSize:14,fontWeight:700,color:logs[0]?.readiness?READINESS_COLORS[logs[0].readiness]:C.textDim}}>{logs[0]?.readiness?READINESS_OPTIONS.find(o=>o.value===logs[0].readiness)?.label:'—'}</div>
                  </div>
                  <button onClick={()=>setShowThrowEntries(s=>!s)} title="Manage throw volume entries" style={{background:'transparent',border:`1px solid ${C.border}`,borderRadius:8,width:32,height:32,display:'flex',alignItems:'center',justifyContent:'center',color:C.textMuted,cursor:'pointer',fontSize:14,flexShrink:0}}>✎</button>
                  <button onClick={()=>setEditingProfile(s=>!s)} title="Edit height, somatotype, ISA classification" style={{background:'transparent',border:`1px solid ${C.border}`,borderRadius:8,width:32,height:32,display:'flex',alignItems:'center',justifyContent:'center',color:C.textMuted,cursor:'pointer',fontSize:14,flexShrink:0}}>📏</button>
                </div>
                {editingProfile&&(
                  <div style={{width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:14}}>
                    <div style={{fontSize:11,fontWeight:700,color:C.gold,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:10}}>Body Classification</div>
                    <div style={{display:'flex',gap:12,flexWrap:'wrap' as const,alignItems:'flex-end'}}>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Height (in)</div>
                        <input type="number" style={{...S.input,width:100}} placeholder="e.g. 73" value={profileForm.height_in} onChange={e=>setProfileForm(f=>({...f,height_in:e.target.value}))}/>
                      </div>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Weight (lbs)</div>
                        <input type="number" style={{...S.input,width:100}} placeholder="e.g. 195" value={profileForm.weight_lbs} onChange={e=>setProfileForm(f=>({...f,weight_lbs:e.target.value}))}/>
                      </div>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Somatotype</div>
                        <select style={{...S.input,width:150}} value={profileForm.somatotype} onChange={e=>setProfileForm(f=>({...f,somatotype:e.target.value}))}>
                          <option value="">— Not set —</option>
                          <option value="ectomorph">Ectomorph</option>
                          <option value="mesomorph">Mesomorph</option>
                          <option value="endomorph">Endomorph</option>
                        </select>
                      </div>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>ISA Classification</div>
                        <select style={{...S.input,width:150}} value={profileForm.isa_classification} onChange={e=>setProfileForm(f=>({...f,isa_classification:e.target.value}))}>
                          <option value="">— Not set —</option>
                          <option value="narrow">Narrow</option>
                          <option value="wide">Wide</option>
                        </select>
                      </div>
                    </div>
                    <div style={{fontSize:10,color:C.textDim,marginTop:8}}>ISA needs a coach/PT feel of the lower rib margins or a relaxed side-on photo — not something to guess from eye alone.</div>

                    <div style={{fontSize:11,fontWeight:700,color:C.gold,textTransform:'uppercase' as const,letterSpacing:'0.5px',margin:'16px 0 10px'}}>Structural Profile</div>
                    {([
                      {group:'Shoulder (per arm — commonly asymmetric in throwers)',fields:[
                        {key:'humeral_torsion_throwing_arm',label:'Humeral Torsion — Throwing Arm',options:[['retroverted','Retroverted'],['anteverted','Anteverted'],['neutral','Neutral']],howToTest:HUMERAL_TORSION_HOW_TO_TEST},
                        {key:'humeral_torsion_glove_arm',label:'Humeral Torsion — Glove Arm',options:[['retroverted','Retroverted'],['anteverted','Anteverted'],['neutral','Neutral']],howToTest:HUMERAL_TORSION_HOW_TO_TEST},
                        {key:'shoulder_laxity',label:'Shoulder Laxity (either arm)',options:[['hypermobile','Hypermobile'],['normal','Normal']],howToTest:SHOULDER_LAXITY_HOW_TO_TEST},
                      ]},
                      {group:'Hip (per leg — trail = drive/back leg, lead = front/landing leg)',fields:[
                        {key:'femoral_torsion_trail_leg',label:'Femoral Torsion — Trail Leg',options:[['retroverted','Retroverted'],['anteverted','Anteverted'],['neutral','Neutral']],howToTest:FEMORAL_TORSION_HOW_TO_TEST},
                        {key:'femoral_torsion_lead_leg',label:'Femoral Torsion — Lead Leg',options:[['retroverted','Retroverted'],['anteverted','Anteverted'],['neutral','Neutral']],howToTest:FEMORAL_TORSION_HOW_TO_TEST},
                        {key:'hip_laxity',label:'Hip Laxity (either leg)',options:[['hypermobile','Hypermobile'],['normal','Normal']],howToTest:HIP_LAXITY_HOW_TO_TEST},
                      ]},
                      {group:'Foot',fields:[
                        {key:'foot_arch_type',label:'Foot Arch Type',options:[['high_arch','High Arch'],['flat','Flat / Flexible']],howToTest:FOOT_ARCH_HOW_TO_TEST},
                      ]},
                      {group:'Elbow',fields:[
                        {key:'elbow_carrying_angle',label:'Carrying Angle',options:[['varus','Varus'],['valgus','Valgus']],howToTest:ELBOW_CARRYING_ANGLE_HOW_TO_TEST},
                        {key:'elbow_laxity',label:'Laxity',options:[['hypermobile','Hypermobile'],['normal','Normal']],howToTest:ELBOW_LAXITY_HOW_TO_TEST},
                      ]},
                    ] as const).map(g=>{
                      const uniqueTests=Array.from(new Set(g.fields.map(f=>f.howToTest)))
                      return (
                      <div key={g.group} style={{marginBottom:12}}>
                        <div style={{fontSize:10,color:C.textMuted,marginBottom:6}}>{g.group}</div>
                        <div style={{display:'flex',gap:12,flexWrap:'wrap' as const,marginBottom:8}}>
                          {g.fields.map(f=>(
                            <div key={f.key}>
                              <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>{f.label}</div>
                              <select style={{...S.input,width:150}} value={(profileForm as any)[f.key]} onChange={e=>setProfileForm(prev=>({...prev,[f.key]:e.target.value}))}>
                                <option value="">— Not set —</option>
                                {f.options.map(([value,label])=><option key={value} value={value}>{label}</option>)}
                              </select>
                            </div>
                          ))}
                        </div>
                        {uniqueTests.map((t,i)=>(
                          <div key={i} style={{fontSize:10,color:C.textDim,lineHeight:1.5,marginBottom:i<uniqueTests.length-1?6:0,padding:'8px 10px',background:'rgba(232,184,75,0.04)',border:'1px solid rgba(232,184,75,0.15)',borderRadius:6}}>
                            <span style={{color:C.gold,fontWeight:700}}>How to test: </span>{t}
                          </div>
                        ))}
                      </div>
                      )
                    })}

                    <div style={{fontSize:11,fontWeight:700,color:C.gold,textTransform:'uppercase' as const,letterSpacing:'0.5px',margin:'16px 0 10px'}}>Body Segment Measurements (tape measure)</div>
                    <div style={{display:'flex',gap:12,flexWrap:'wrap' as const}}>
                      {([
                        ['upper_arm_in','Upper Arm'],['forearm_in','Forearm to Wrist'],
                        ['upper_leg_in','Upper Leg'],['lower_leg_in','Lower Leg'],
                        ['shoulder_width_in','Shoulder Width'],['trunk_length_in','Trunk Length'],
                      ] as const).map(([key,label])=>(
                        <div key={key}>
                          <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>{label} (in)</div>
                          <input type="number" style={{...S.input,width:100}} placeholder="e.g. 14.5" value={(profileForm as any)[key]} onChange={e=>setProfileForm(prev=>({...prev,[key]:e.target.value}))}/>
                        </div>
                      ))}
                    </div>
                    <div style={{fontSize:10,color:C.textDim,marginTop:8}}>Single value per measurement, not per side. Not yet used in any calculation — stored for reference only.</div>

                    <button onClick={saveProfileClassification} style={{...S.btn('gold'),marginTop:16}}>Save</button>
                    {profileSaveError&&<div style={{fontSize:12,color:C.red,marginTop:8,padding:'8px 10px',background:'rgba(248,81,73,0.1)',borderRadius:6}}>{profileSaveError}</div>}
                  </div>
                )}
                {showThrowEntries&&(
                  <div style={{width:'100%'}}>
                    {throwEntries.length>0&&(
                      <div style={{display:'flex',flexDirection:'column' as const,gap:6,marginBottom:10}}>
                        {throwEntries.map((entry:any)=>(
                          <div key={entry.id} style={{display:'flex',alignItems:'center',gap:12,background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'8px 12px'}}>
                            <div style={{flex:1,fontSize:13,color:C.white,fontWeight:600}}>{entry.label}</div>
                            <div style={{fontSize:12,color:C.textMuted,minWidth:60}}>{entry.weekly_count}/wk</div>
                            <div style={{fontSize:11,color:C.textMuted,textTransform:'capitalize' as const,minWidth:70}}>{entry.surface}</div>
                            <div style={{fontSize:11,color:C.textMuted,minWidth:50}}>{entry.effort_tier}</div>
                            <button onClick={()=>deleteThrowEntry(entry.id)} style={{background:'transparent',border:'none',color:C.red,cursor:'pointer',fontSize:14}}>✕</button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div style={{display:'flex',gap:8,alignItems:'flex-end',flexWrap:'wrap' as const}}>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Label</div>
                        <input type="text" style={{...S.input,width:160}} placeholder="e.g. Bullpen" value={newThrowEntry.label} onChange={e=>setNewThrowEntry(d=>({...d,label:e.target.value}))}/>
                      </div>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Weekly Count</div>
                        <input type="number" style={{...S.input,width:100}} value={newThrowEntry.weekly_count} onChange={e=>setNewThrowEntry(d=>({...d,weekly_count:e.target.value}))}/>
                      </div>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Surface</div>
                        <select style={{...S.input,width:120}} value={newThrowEntry.surface} onChange={e=>setNewThrowEntry(d=>({...d,surface:e.target.value}))}>
                          <option value="">—</option>
                          <option value="mound">Mound</option>
                          <option value="flat">Flat Ground</option>
                        </select>
                      </div>
                      <div>
                        <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>Effort Tier</div>
                        <select style={{...S.input,width:120}} value={newThrowEntry.effort_tier} onChange={e=>setNewThrowEntry(d=>({...d,effort_tier:e.target.value}))}>
                          <option value="">—</option>
                          <option value="80-90">80-90%</option>
                          <option value="90-95">90-95%</option>
                          <option value="95+">95%+</option>
                        </select>
                      </div>
                      <button onClick={addThrowEntry} style={S.btn('gold')}>Add</button>
                    </div>
                    <div style={{fontSize:10,color:C.textDim,marginTop:6}}>Effort and surface multipliers are estimates from published research, not exact measurements for this athlete.</div>
                  </div>
                )}
              </div>

              <ProgressOverview pitcherId={selected.id} mode="coach"/>

              <div style={{display:'flex',gap:6,marginBottom:16,flexWrap:'wrap' as const}}>
                {['benchmarks','logs','program','iq','mechanics','Bar speed tool','Sprint tool'].map(t=>(
                  <button key={t} style={S.tab(tab===t)} onClick={()=>{setTab(t);if(t==='benchmarks')setTestView(null)}}>{t==='benchmarks'?'tests & benchmarks':t}</button>
                ))}
              </div>

              {tab==='benchmarks'&&testView==='cmj'&&(
                <div>
                  <BackToBenchmarks onClick={()=>setTestView(null)}/>
                  <div style={{display:'inline-block',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'12px 14px',marginBottom:12}}>
                    <div style={{fontSize:10,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4}}>CMJ Tests</div>
                    <div style={{fontSize:22,fontWeight:700,color:C.white}}>{cmjResults.length}</div>
                  </div>

                  {/* CMJ Trends */}
                  {cmjResults.length>1&&(()=>{
                    const asc=[...cmjResults].reverse()
                    const heightHist=asc.map(r=>({date:r.test_date,value:r.jump_height_in})).filter(h=>h.value!=null)
                    const rsiHist=asc.map(r=>({date:r.test_date,value:r.rsi_mod})).filter(h=>h.value!=null)
                    const powerHist=asc.map(r=>({date:r.test_date,value:r.peak_power_per_kg})).filter(h=>h.value!=null)
                    return (
                      <div style={{...S.card,marginBottom:12}}>
                        <div style={{fontSize:11,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:12}}>CMJ Trends</div>
                        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:10}}>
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

                  {/* Neuro Classification */}
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8,flexWrap:'wrap' as const,gap:8}}>
                    <TestVideoLink testKey="cmj" videos={testVideos} onSave={saveTestVideo}/>
                    <div style={{display:'flex',gap:8}}>
                      {cmjResults.length>0&&(
                        <button onClick={()=>setShowCmjHistory(s=>!s)} style={S.btn()}>{showCmjHistory?'Hide':'Manage'} CMJ History</button>
                      )}
                      <button onClick={()=>{setCmjErr('');setCmjCalc(null);setCmjEditingId(null);setCmjModal(true)}} style={S.btn('gold')}>+ Log CMJ</button>
                    </div>
                  </div>
                  {showCmjHistory&&cmjResults.length>0&&(
                    <div style={{display:'flex',flexDirection:'column' as const,gap:6,marginBottom:12}}>
                      {cmjResults.map((row:any)=>(
                        <div key={row.id} style={{display:'flex',alignItems:'center',gap:12,background:C.bg3,border:`1px solid ${C.border}`,borderRadius:8,padding:'8px 12px'}}>
                          <div style={{fontSize:12,color:C.white,fontWeight:600,minWidth:80}}>{row.test_date}</div>
                          <div style={{fontSize:11,color:C.textMuted,minWidth:90}}>{row.jump_height_in?.toFixed(1)} in jump</div>
                          <div style={{fontSize:11,color:C.textMuted,minWidth:90}}>{row.peak_power_per_kg?.toFixed(1)} W/kg</div>
                          <div style={{fontSize:11,color:C.textMuted,flex:1}}>RSI {row.rsi_mod?.toFixed(2)}</div>
                          <button onClick={()=>openEditCmj(row)} title="Edit this entry" style={{background:'transparent',border:'none',color:C.textMuted,cursor:'pointer',fontSize:13}}>✎</button>
                          <button onClick={()=>deleteCmjResult(row)} title="Delete this entry" style={{background:'transparent',border:'none',color:C.red,cursor:'pointer',fontSize:14}}>✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                  {latestCMJ?(
                    <div style={{...S.card,border:`1px solid ${classCol.border}`,background:classCol.bg,marginBottom:12}}>
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:12}}>
                        <div>
                          <div style={{fontSize:10,color:classCol.text,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:4}}>Neuro Classification</div>
                          <div style={{fontSize:20,fontWeight:700,color:classCol.text}}>{classification}</div>
                          {rule&&<div style={{fontSize:12,color:C.textMuted,marginTop:4}}>{rule.emphasis}</div>}
                        </div>
                        <div style={{textAlign:'right'}}>
                          <div style={{fontSize:10,color:C.textMuted,marginBottom:4}}>Load Range</div>
                          <div style={{fontSize:16,fontWeight:700,color:C.white}}>{rule?.load_range||'—'}</div>
                        </div>
                      </div>
                      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:8,marginBottom:12}}>
                        {[
                          {label:'Jump Height',val:`${latestCMJ.jump_height_in?.toFixed(1)} in`,tier:jumpTier,refMedian:'15.7 in'},
                          {label:'PP/kg (Magnitude)',val:`${latestCMJ.peak_power_per_kg?.toFixed(1)} W/kg`,tier:ppTier,refMedian:'55.4 W/kg'},
                          {label:'RSI (Rate)',val:latestCMJ.rsi_mod?.toFixed(2),tier:rsiTier},
                        ].map(m=>(
                          <div key={m.label} style={{background:'rgba(0,0,0,0.2)',borderRadius:8,padding:'10px 12px'}}>
                            <div style={{fontSize:10,color:C.textMuted,marginBottom:4}}>{m.label}</div>
                            <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:4}}>{m.val}</div>
                            <TierBadge tier={m.tier}/>
                            {m.refMedian&&<div style={{fontSize:9,color:C.textDim,marginTop:4}} title="Median across 1,934 CMJ tests (all levels), separate from this app's own Above Average/Good/Developing/Limited tiers above">Ref. median: {m.refMedian}</div>}
                          </div>
                        ))}
                      </div>
                      <RecommendedExercisesBlock exercises={cmjRecommendation.exercises} notes={cmjRecommendation.notes} accentColor={classCol.text} parsedPrinciples={parsedPrinciples}/>
                    </div>
                  ):(
                    <div style={{...S.card,border:'1px solid rgba(163,113,247,0.2)',background:'rgba(163,113,247,0.04)',marginBottom:12}}>
                      <div style={{fontSize:11,color:C.purple,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:6}}>Neuro Classification</div>
                      <div style={{fontSize:13,color:C.textDim}}>No CMJ data yet.</div>
                    </div>
                  )}

                </div>
              )}

              {tab==='benchmarks'&&testView==='hop'&&(
                <div>
                  <BackToBenchmarks onClick={()=>setTestView(null)}/>
                  <div style={S.card}>
                    <div style={{fontSize:11,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:12}}>Hop Test</div>
                    <HopTestPanel pitcherId={selected.id}/>
                  </div>
                </div>
              )}

              {tab==='benchmarks'&&testView==='depth'&&(
                <div>
                  <BackToBenchmarks onClick={()=>setTestView(null)}/>
                  <div style={S.card}>
                    <div style={{fontSize:11,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:12}}>Depth Jump</div>
                    <DepthJumpPanel pitcherId={selected.id}/>
                  </div>
                </div>
              )}

              {tab==='benchmarks'&&testView==='mobility'&&(
                <div>
                  <BackToBenchmarks onClick={()=>setTestView(null)}/>
                  <div style={S.card}>
                    <div style={{fontSize:11,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:12}}>Mobility Range</div>
                    <MobilityTool pitcherId={selected.id}/>
                  </div>
                </div>
              )}

              {tab==='benchmarks'&&testView==='pushup'&&(
                <div>
                  <BackToBenchmarks onClick={()=>setTestView(null)}/>
                  <div style={S.card}>
                    <div style={{fontSize:11,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:12}}>Plyo Push-Up</div>
                    <PlyoPushupPanel pitcherId={selected.id}/>
                  </div>
                </div>
              )}

              {tab==='logs'&&(
                <div style={S.card}>
                  <div style={{fontSize:11,color:C.textMuted,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginBottom:12}}>All Logs ({logs.length})</div>
                  {logs.length===0&&<div style={{color:C.textDim,fontSize:13}}>No logs yet.</div>}
                  <div style={{overflowX:'auto' as const}}>
                    <table style={{width:'100%',borderCollapse:'collapse' as const,fontSize:12}}>
                      <thead><tr style={{borderBottom:`1px solid ${C.border}`}}>
                        {['Date','Vel','Sprint','Pitches','HE','Feeling','Readiness','Soreness'].map(h=><th key={h} style={{padding:'8px 10px',textAlign:'left' as const,color:C.textMuted,fontSize:10,textTransform:'uppercase' as const}}>{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {logs.map((log:any,i:number)=>(
                          <tr key={i} style={{borderBottom:`1px solid ${C.border}`}}>
                            <td style={{padding:'8px 10px',color:C.textMuted}}>{log.log_date}</td>
                            <td style={{padding:'8px 10px',color:C.gold,fontWeight:600}}>{log.velocity?`${log.velocity} mph`:'—'}</td>
                            <td style={{padding:'8px 10px'}}>{log.sprint_time?`${log.sprint_time}s`:'—'}</td>
                            <td style={{padding:'8px 10px'}}>{log.pitch_count||'—'}</td>
                            <td style={{padding:'8px 10px'}}>{log.high_effort_throws||'—'}</td>
                            <td style={{padding:'8px 10px'}}><span style={{color:log.feeling>=7?C.teal:log.feeling>=4?C.gold:C.red,fontWeight:600}}>{log.feeling?`${log.feeling}/10`:'—'}</span></td>
                            <td style={{padding:'8px 10px'}}>{log.readiness?<span style={{color:READINESS_COLORS[log.readiness]}}>{READINESS_OPTIONS.find(o=>o.value===log.readiness)?.label}</span>:'—'}</td>
                            <td style={{padding:'8px 10px',color:C.red}}>{log.soreness?.join(', ')||'—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab==='program'&&(
                <div>
                  <div style={{display:'flex',gap:10,alignItems:'center',marginBottom:12,padding:'8px 14px',background:isCurrentWeek?C.bg2:'rgba(232,184,75,0.08)',border:`1px solid ${isCurrentWeek?C.border:C.goldDim}`,borderRadius:8}}>
                    <button onClick={()=>navigateWeek(-1)} style={{...S.btn(),padding:'5px 10px'}}>◂ Prev</button>
                    <div style={{fontSize:12,fontWeight:700,color:C.white}}>Week of {viewingWeekOf}</div>
                    <button onClick={()=>navigateWeek(1)} style={{...S.btn(),padding:'5px 10px'}}>Next ▸</button>
                    {!isCurrentWeek&&<button onClick={jumpToCurrentWeek} style={{...S.btn('gold'),padding:'5px 10px'}}>Jump to Current</button>}
                    {!isCurrentWeek&&<span style={{fontSize:11,color:C.gold,fontWeight:700}}>Read-only — past week</span>}
                    {isCurrentWeek&&program?.carried_forward&&!program?.first_edited_at&&<span style={{fontSize:11,color:C.textMuted}}>Carried forward from last week, not yet edited — excluded from prescribed load until you make a change</span>}
                  </div>

                  {/* Suggested Corrective Work -- the Power Tests (Marginal/Deficit) and
                      Mobility/Stability Screens (Limited/Fail) sections from the Benchmarks tab,
                      surfaced here where the week actually gets built. Informational only, same
                      as the CMJ recommendation elsewhere in this app -- add matching exercises
                      through the normal picker below, same engine checks apply either way. */}
                  {(()=>{
                    const correctiveFlags=[...flaggedPowerTests(latestBenchmarks),...flaggedMobilityScreens(latestMobilityScreens)]
                    if (!correctiveFlags.length) return null
                    return (
                      <div style={{...S.card,marginBottom:16,border:'1px solid rgba(248,81,73,0.25)',background:'rgba(248,81,73,0.04)'}}>
                        <div style={{fontSize:11,color:C.textDim}}>From this pitcher's Power Tests and Mobility Screens on the Benchmarks tab. Add matching exercises below through the normal picker.</div>
                        <RecommendedWorkList items={correctiveFlags} getRecommendation={getRecommendation}/>
                      </div>
                    )
                  })()}

                  <div style={{display:'flex',gap:12,flexWrap:'wrap' as const,marginBottom:16,padding:'10px 14px',background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8,alignItems:'center'}}>
                    <span style={{fontSize:10,color:C.textDim,fontWeight:700,textTransform:'uppercase' as const,letterSpacing:'1px',marginRight:4}}>Categories:</span>
                    {CATEGORIES.map(cat=>(
                      <div key={cat.key} style={{display:'flex',alignItems:'center',gap:5}}>
                        <div style={{width:10,height:10,borderRadius:2,background:cat.color,opacity:0.85}}/>
                        <span style={{fontSize:10,color:C.textMuted}}>{cat.key}</span>
                      </div>
                    ))}
                    <div style={{marginLeft:'auto',display:'flex',alignItems:'center',gap:10}}>
                      {CNS_VALUES.map(c=>(
                        <div key={c} style={{display:'flex',alignItems:'center',gap:4}}>
                          <div style={{width:7,height:7,borderRadius:'50%',background:CNS_COLORS[c].dot}}/>
                          <span style={{fontSize:10,color:C.textMuted}}>{c}</span>
                        </div>
                      ))}
                    </div>
                    <button disabled={!isCurrentWeek} style={S.btn('gold')} onClick={()=>{setCoachNoteText('');setCoachNoteModal(true)}}>Claude</button>
                    <button disabled={!isCurrentWeek} style={{...S.btn(),background:'rgba(88,166,255,0.1)',color:'#58a6ff',border:'1px solid rgba(88,166,255,0.3)'}} onClick={()=>{setImportModal(true);setImportResult(null)}}>Import</button>
                    <button onClick={copyWeekToClipboard} style={S.btn()}>{copySuccess?'✓ Copied':'Copy Week'}</button>
                    <button disabled={!isCurrentWeek} onClick={clearWeek} style={{...S.btn(),background:'rgba(248,81,73,0.1)',color:C.red,border:'1px solid rgba(248,81,73,0.3)'}}>Clear Week</button>
                  </div>
                  {promptSectionSummary&&<div style={{fontSize:11,color:C.textMuted,marginTop:-8,marginBottom:12}}>Last Claude prompt — {promptSectionSummary}</div>}
                  <div style={{overflowX:'auto' as const}}>
                    <div style={{minWidth:900}}>
                      <div style={{display:'grid',gridTemplateColumns:'130px repeat(7,1fr)',gap:4,marginBottom:4}}>
                        <div/>
                        {DAYS.map(d=>(
                          <div key={d} style={{textAlign:'center',padding:'6px 4px',fontSize:11,fontWeight:700,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',background:C.bg2,borderRadius:6,border:`1px solid ${C.border}`}}>{d.slice(0,3)}</div>
                        ))}
                      </div>
                      {CATEGORIES.map(cat=>(
                        <div key={cat.key} style={{display:'grid',gridTemplateColumns:'130px repeat(7,1fr)',gap:4,marginBottom:4}}>
                          <div style={{display:'flex',alignItems:'center',gap:8,padding:'0 10px',background:cat.bg,border:`1px solid ${cat.border}`,borderRadius:6}}>
                            <div style={{width:3,height:28,borderRadius:2,background:cat.color,flexShrink:0}}/>
                            <span style={{fontSize:10,fontWeight:700,color:cat.color,textTransform:'uppercase' as const,letterSpacing:'0.5px',lineHeight:1.2}}>{cat.key}</span>
                          </div>
                          {DAYS.map((day)=>{
                            const key=`${day}___${cat.key}`
                            const exercises=structuredDays[key]||[]
                            const note=cellNotes[key]||''
                            const isExpanded=expandedCell===key
                            return(
                              <div key={day}
                                onDragOver={e=>{if(isCurrentWeek&&dragDay()===day){e.preventDefault();if(dragOverKey!==key)setDragOverKey(key)}}}
                                onDragLeave={()=>{if(dragOverKey===key)setDragOverKey(null)}}
                                onDrop={e=>{e.preventDefault();const s=takeDrag();if(s)moveExercise(s.key,s.idx,key,exercises.length)}}
                                style={{background:C.bg2,border:`1px solid ${dragOverKey===key?C.gold:C.border}`,borderRadius:6,padding:6,minHeight:60}}>
                                {displayOrder<any>(exercises).map(({item:ex,idx:i,label:ssLabel,group:ssGroup,groupStart:ssStart},pos,arr)=>{
                                  const prescription=formatPrescriptionPlain(ex)
                                  return (
                                  <Fragment key={i}>
                                  {ssStart&&<div style={{fontSize:8,fontWeight:700,letterSpacing:'0.6px',color:C.gold,textTransform:'uppercase' as const,margin:'4px 0 2px 2px'}}>Superset {ssGroup}</div>}
                                  <div
                                    draggable={isCurrentWeek}
                                    onDragStart={e=>{startDrag(key,i);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i))}}
                                    onDragEnd={()=>endDrag()}
                                    onDragOver={e=>{if(isCurrentWeek&&dragDay()===day){e.preventDefault()}}}
                                    onDrop={e=>{e.preventDefault();e.stopPropagation();const s=takeDrag();if(s)moveExercise(s.key,s.idx,key,i)}}
                                    style={{background:cat.bg,borderLeft:`3px solid ${ssGroup?C.gold:cat.color}`,borderRadius:4,padding:'4px 6px',marginBottom:3,display:'flex',alignItems:'flex-start',gap:5,cursor:isCurrentWeek?'grab':'default'}}>
                                    <div style={{flex:1,minWidth:0}}>
                                      <div style={{display:'flex',alignItems:'center',gap:4,marginBottom:1}}>
                                        {ssLabel&&<span style={{fontSize:9,fontWeight:800,color:C.gold,flexShrink:0}}>{ssLabel}</span>}
                                        <CNSDot cns={ex.cns}/>
                                        <span style={{fontSize:10,fontWeight:700,color:C.white,whiteSpace:'nowrap' as const,overflow:'hidden',textOverflow:'ellipsis',maxWidth:90}}>{ex.name}</span>
                                      </div>
                                      <div style={{fontSize:9,color:cat.color,fontWeight:600}}>
                                        {prescription.main}
                                        {prescription.code&&<span title={prescription.code} style={{color:C.textDim,fontWeight:400,marginLeft:4}}>({prescription.code})</span>}
                                      </div>
                                      {ex.notes&&<div style={{fontSize:9,color:C.textDim,fontStyle:'italic',marginTop:1}}>{ex.notes}</div>}
                                      {exerciseVideos[ex.id]&&<a href={exerciseVideos[ex.id]} target="_blank" rel="noopener noreferrer" style={{fontSize:9,color:C.blue,display:'block',marginTop:2}}>Video</a>}
                                    </div>
                                    {isCurrentWeek&&(
                                      <span style={{display:'flex',flexDirection:'column',flexShrink:0,lineHeight:1}}>
                                        <button disabled={pos===0} onClick={()=>nudgeExercise(key,i,-1)} aria-label="Move up" style={{background:'transparent',border:'none',color:pos===0?C.textDim:C.textMuted,cursor:pos===0?'default':'pointer',fontSize:9,padding:'0 3px',lineHeight:1}}>▲</button>
                                        <button disabled={pos===arr.length-1} onClick={()=>nudgeExercise(key,i,1)} aria-label="Move down" style={{background:'transparent',border:'none',color:pos===arr.length-1?C.textDim:C.textMuted,cursor:pos===arr.length-1?'default':'pointer',fontSize:9,padding:'0 3px',lineHeight:1}}>▼</button>
                                      </span>
                                    )}
                                    {isCurrentWeek&&<button onClick={()=>openPicker(day,cat.key,{idx:i,ex})} style={{background:'transparent',border:'none',color:C.gold,cursor:'pointer',fontSize:9,padding:'0 2px',lineHeight:1,flexShrink:0}}>edit</button>}
                                    {isCurrentWeek&&<button onClick={()=>setCopyModal({ex,fromKey:key})} style={{background:'transparent',border:'none',color:C.blue,cursor:'pointer',fontSize:9,padding:'0 2px',lineHeight:1,flexShrink:0}}>copy</button>}
                                    {isCurrentWeek&&<button onClick={()=>removeExercise(key,i)} style={{background:'transparent',border:'none',color:C.textDim,cursor:'pointer',fontSize:11,padding:'0 2px',lineHeight:1,flexShrink:0}}>x</button>}
                                  </div>
                                  </Fragment>
                                  )
                                })}
                                {note&&!isExpanded&&<div style={{fontSize:9,color:C.textDim,fontStyle:'italic',marginTop:exercises.length>0?3:0,cursor:isCurrentWeek?'pointer':'default'}} onClick={()=>isCurrentWeek&&setExpandedCell(key)}>{note.length>40?note.slice(0,40)+'...':note}</div>}
                                {isExpanded&&isCurrentWeek&&<textarea autoFocus style={{width:'100%',background:C.bg3,border:`1px solid ${cat.border}`,borderRadius:4,padding:'4px 6px',fontSize:10,color:C.text,resize:'none' as const,outline:'none',minHeight:52,boxSizing:'border-box' as const,marginTop:3,fontFamily:'system-ui'}} value={note} onChange={e=>updateCellNote(day,cat.key,e.target.value)} onBlur={()=>setExpandedCell(null)} placeholder="Coaching note..."/>}
                                {isCurrentWeek&&(
                                  <div style={{display:'flex',gap:3,marginTop:4}}>
                                    <button onClick={()=>openPicker(day,cat.key)} style={{flex:1,background:'transparent',border:`1px dashed ${C.border}`,borderRadius:4,color:C.textDim,fontSize:9,padding:'3px 0',cursor:'pointer',textAlign:'center' as const}}>+ exercise</button>
                                    <button onClick={()=>setExpandedCell(isExpanded?null:key)} style={{background:'transparent',border:`1px dashed ${C.border}`,borderRadius:4,color:C.textDim,fontSize:9,padding:'3px 5px',cursor:'pointer'}}>note</button>
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab==='iq'&&(
                <div style={{padding:4}}><PitchingIQTab/></div>
              )}

              {tab==='benchmarks'&&testView===null&&(
                <div style={{padding:4}}>
                  <TestCards onOpen={k=>setTestView(k)} items={[
                    {key:'cmj',title:'CMJ',blurb:'Squat down, then jump as high as possible.',
                      latest:cmjResults[0]?.jump_height_in!=null?`${cmjResults[0].jump_height_in.toFixed(1)} in jump height`:null,
                      latestDate:cmjResults[0]?.test_date??null,count:cmjResults.length},
                    {key:'hop',title:'Hop Test',blurb:'Repeated hops in place, landing on the same spot.',
                      latest:hopResults[0]?.avg_rsi!=null?`Average RSI ${hopResults[0].avg_rsi.toFixed(2)}`:null,
                      latestDate:hopResults[0]?.test_date??null,count:hopResults.length},
                    {key:'pushup',title:'Plyo Push-Up',blurb:'Push-ups explosive enough to leave the ground.',
                      latest:plyoResults[0]?.avg_flight_sec!=null?`${Math.round(plyoResults[0].avg_flight_sec*1000)} ms average flight`:null,
                      latestDate:plyoResults[0]?.test_date??null,count:plyoResults.length},
                    ...extraTestCards,
                  ]}/>
                  <AthleticBenchmarks pitcherId={selected.id} getRecommendation={getRecommendation} cmjResults={cmjResults} hopResults={hopResults} showCorrelations/>
                </div>
              )}

              {tab==='mechanics'&&(
                <div style={{padding:4}}><PitchMechanics2D pitcherId={selected.id} coach/></div>
              )}

              {tab==='Bar speed tool'&&(
                <div style={{padding:4}}><BarSpeedTool/></div>
              )}

              {tab==='Sprint tool'&&(
                <div style={{padding:4}}><SprintVideoTool/></div>
              )}
            </div>
            )
          })()}

          {view==='adherence'&&(()=>{
            const daysSince=(dateStr:string|null|undefined)=>{
              if(!dateStr) return null
              const diffMs=Date.now()-new Date(dateStr+'T00:00:00').getTime()
              return Math.floor(diffMs/(1000*60*60*24))
            }
            // Whole calendar days since the athlete last opened their dashboard (local time).
            const daysSinceSeen=(iso:string|null|undefined)=>{
              if(!iso) return null
              const d=new Date(iso)
              if(isNaN(d.getTime())) return null
              const startOf=(x:Date)=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime()
              return Math.round((startOf(new Date())-startOf(d))/(1000*60*60*24))
            }
            const rows=pitchers.map(p=>{
              const seenIso=lastSeen[p.id]||null
              const lastDate=lastLogDates[p.id]||null
              return {p,seenIso,days:daysSinceSeen(seenIso),sessionDays:daysSince(lastDate)}
            }).sort((a,b)=>(b.days??999)-(a.days??999)||String(a.p.full_name||'').localeCompare(String(b.p.full_name||'')))
            const statusFor=(days:number|null)=>{
              if(days===null) return {label:'Not yet seen',color:C.textMuted,bg:C.bg3}
              if(days>=5) return {label:`${days}d ago`,color:C.red,bg:C.redBg}
              if(days>=2) return {label:`${days}d ago`,color:C.gold,bg:C.goldBg}
              return {label:days===0?'Today':'Yesterday',color:C.teal,bg:'rgba(57,211,83,0.1)'}
            }
            const sessionText=(d:number|null)=>d===null?'No session logged yet':d===0?'Logged a session today':d===1?'Last logged session: yesterday':`Last logged session: ${d} days ago`
            return (
              <div style={{padding:'24px 28px',maxWidth:720}}>
                <div style={{fontSize:18,fontWeight:700,color:C.white,marginBottom:4}}>Last login</div>
                <div style={{fontSize:12,color:C.textMuted,marginBottom:20}}>When each athlete last opened their dashboard, longest ago at the top. Their last logged workout is underneath.</div>
                {!lastSeenTracked&&(
                  <div style={{fontSize:12,color:C.gold,marginBottom:16,padding:'8px 12px',background:C.goldBg,border:`1px solid ${C.goldDim}`,borderRadius:6}}>
                    Login times are not being recorded yet. Run sql/athlete_last_seen.sql in Supabase to start. Athletes show here after the next time they open the app.
                  </div>
                )}
                {rows.length===0?(
                  <div style={{fontSize:13,color:C.textDim}}>No pitchers yet.</div>
                ):(
                  <div style={{display:'flex',flexDirection:'column',gap:6}}>
                    {rows.map(({p,seenIso,days,sessionDays})=>{
                      const s=statusFor(days)
                      return (
                        <div key={p.id} onClick={()=>selectPitcher(p)} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 14px',background:C.bg2,border:`1px solid ${C.border}`,borderRadius:8,cursor:'pointer'}}>
                          <Avatar name={p.full_name||'?'} size={28}/>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontSize:13,fontWeight:500,color:C.text,whiteSpace:'nowrap' as const,overflow:'hidden',textOverflow:'ellipsis'}}>{p.full_name}</div>
                            <div style={{fontSize:11,color:C.textDim}}>{sessionText(sessionDays)}</div>
                          </div>
                          <div style={{textAlign:'right' as const}}>
                            <span style={{fontSize:11,fontWeight:700,padding:'4px 10px',borderRadius:10,background:s.bg,color:s.color,whiteSpace:'nowrap' as const}}>{s.label}</span>
                            {seenIso&&<div style={{fontSize:10,color:C.textDim,marginTop:3}}>{new Date(seenIso).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</div>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })()}

          {view==='library'&&(
            <div>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16}}>
                <div>
                  <div style={{fontSize:20,fontWeight:700,color:C.white,marginBottom:4}}>EXERCISE LIBRARY</div>
                  <div style={{fontSize:13,color:C.textMuted}}>{EXERCISE_DB.length} exercises · {customExercises.length} custom · {Object.keys(overrides).length} overrides</div>
                </div>
                <div style={{display:'flex',gap:8}}>
                  <button onClick={backfillExerciseDescriptions} disabled={backfillRunning} style={{...S.btn(),padding:'9px 16px'}} title="Fills in missing exercise descriptions in every pitcher's saved programs from the current library. Safe to run more than once.">{backfillRunning?'Backfilling...':'Backfill Descriptions'}</button>
                  <button onClick={()=>{setExerciseImportModal(true);setExerciseImportResult(null)}} style={{...S.btn(),padding:'9px 16px'}}>+ Bulk Import</button>
                  <button onClick={()=>{setShowCustomForm(true);setCustomForm(BLANK_CUSTOM)}} style={{...S.btn('gold'),padding:'9px 16px'}}>+ New Exercise</button>
                </div>
              </div>
              {backfillResult&&<div style={{fontSize:12,color:backfillResult.startsWith('✅')?'#39d353':backfillResult.startsWith('⚠️')?'#f0883e':'#f85149',marginBottom:16,lineHeight:1.5}}>{backfillResult}</div>}

              {showCustomForm&&(
                <div style={{...S.card,border:'1px solid rgba(232,184,75,0.3)',marginBottom:16}}>
                  <div style={{fontSize:13,fontWeight:700,color:C.white,marginBottom:12}}>New Exercise</div>
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:10}}>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Name *</label>
                      <input style={S.input} placeholder="e.g. Banded Hip Hinge" value={customForm.name} onChange={e=>setCustomForm((f:any)=>({...f,name:e.target.value}))}/>
                    </div>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Pattern *</label>
                      <input style={S.input} placeholder="e.g. Hinge, Rotation..." value={customForm.pattern} onChange={e=>setCustomForm((f:any)=>({...f,pattern:e.target.value}))}/>
                    </div>
                  </div>
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:10}}>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Category</label>
                      <select style={{...S.input}} value={customForm.category} onChange={e=>setCustomForm((f:any)=>({...f,category:e.target.value}))}>
                        {CATEGORIES.map(c=><option key={c.key} value={c.key}>{c.key}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>CNS Load</label>
                      <select style={{...S.input}} value={customForm.cns} onChange={e=>setCustomForm((f:any)=>({...f,cns:e.target.value}))}>
                        <option value="High">High</option>
                        <option value="Moderate">Moderate</option>
                        <option value="Low">Low</option>
                      </select>
                    </div>
                  </div>
                  <div style={{marginBottom:12}}>
                    <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Description</label>
                    <textarea style={{...S.input,minHeight:60,resize:'vertical' as const}} placeholder="Brief description..." value={customForm.description} onChange={e=>setCustomForm((f:any)=>({...f,description:e.target.value}))}/>
                  </div>
                  {customForm.category==='Speed/Power'&&(
                    <div style={{marginBottom:12}}>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Ground Contacts / Rep</label>
                      <input type="number" min="0" style={{...S.input,maxWidth:160}} placeholder="e.g. 1 (leave blank if not a jump/landing exercise)" value={customForm.ground_contacts_per_rep||''} onChange={e=>setCustomForm((f:any)=>({...f,ground_contacts_per_rep:e.target.value}))}/>
                      <div style={{fontSize:10,color:C.textDim,marginTop:4}}>Only for exercises with a landing/ground-contact component (jumps, bounds). Leave blank for sprints, throws, or non-plyo work — those don't count toward the Speed/Power volume guardrail.</div>
                    </div>
                  )}
                  <div style={{display:'flex',gap:8}}>
                    <button style={S.btn('gold')} onClick={saveCustomExercise} disabled={!customForm.name.trim()||!customForm.pattern.trim()||customSaving}>{customSaving?'Saving...':'Save Exercise'}</button>
                    <button style={S.btn()} onClick={()=>setShowCustomForm(false)}>Cancel</button>
                  </div>
                </div>
              )}

              {editingExercise&&editForm&&(
                <div style={{...S.card,border:`1px solid ${CAT_MAP[editingExercise.category]?.border||C.border}`,marginBottom:16}}>
                  <div style={{fontSize:13,fontWeight:700,color:C.white,marginBottom:12}}>Editing: {editingExercise.name}</div>
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:10}}>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Name</label>
                      <input style={S.input} value={editForm.name} onChange={e=>setEditForm((f:any)=>({...f,name:e.target.value}))}/>
                    </div>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Pattern</label>
                      <input style={S.input} value={editForm.pattern} onChange={e=>setEditForm((f:any)=>({...f,pattern:e.target.value}))}/>
                    </div>
                  </div>
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:10}}>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Category</label>
                      <select style={{...S.input}} value={editForm.category} onChange={e=>setEditForm((f:any)=>({...f,category:e.target.value}))}>
                        {CATEGORIES.map(c=><option key={c.key} value={c.key}>{c.key}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>CNS Load</label>
                      <select style={{...S.input}} value={editForm.cns} onChange={e=>setEditForm((f:any)=>({...f,cns:e.target.value}))}>
                        <option value="High">High</option>
                        <option value="Moderate">Moderate</option>
                        <option value="Low">Low</option>
                      </select>
                    </div>
                  </div>
                  <div style={{marginBottom:12}}>
                    <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Description</label>
                    <textarea style={{...S.input,minHeight:60,resize:'vertical' as const}} value={editForm.description} onChange={e=>setEditForm((f:any)=>({...f,description:e.target.value}))}/>
                  </div>
                  <div style={{display:'flex',gap:8}}>
                    <button style={S.btn('gold')} onClick={saveEdit} disabled={editSaving}>{editSaving?'Saving...':'Save Changes'}</button>
                    <button style={S.btn()} onClick={()=>{setEditingExercise(null);setEditForm(null)}}>Cancel</button>
                  </div>
                </div>
              )}

              <div style={{display:'flex',gap:8,marginBottom:12}}>
                <input style={{...S.input,flex:1}} placeholder="Search exercises..." value={libSearch} onChange={e=>setLibSearch(e.target.value)}/>
                <select style={{...S.input,width:'auto'}} value={libCat} onChange={e=>setLibCat(e.target.value)}>
                  <option value="All">All Categories</option>
                  {CATEGORIES.map(c=><option key={c.key} value={c.key}>{c.key}</option>)}
                </select>
              </div>

              <div style={{...S.card,padding:0,overflow:'hidden'}}>
                <table style={{width:'100%',borderCollapse:'collapse' as const,fontSize:12}}>
                  <thead>
                    <tr style={{borderBottom:`1px solid ${C.border}`,background:C.bg3}}>
                      {['Exercise','Category','CNS','Pattern','Video',''].map(h=>(
                        <th key={h} style={{padding:'10px 12px',textAlign:'left' as const,color:C.textMuted,fontSize:10,textTransform:'uppercase' as const,letterSpacing:'0.5px',fontWeight:700}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLibrary.map((ex:any)=>{
                      const catDef=CAT_MAP[ex.category]
                      const cnsDef=CNS_COLORS[ex.cns]||CNS_COLORS['Low']
                      const isCustom=ex.id.startsWith('custom_')
                      const hasOverride=!!overrides[ex.id]
                      const hasVideo=!!exerciseVideos[ex.id]
                      return(
                        <tr key={ex.id} style={{borderBottom:`1px solid ${C.border}`}}>
                          <td style={{padding:'10px 12px'}}>
                            <div style={{display:'flex',alignItems:'center',gap:8}}>
                              <div style={{width:3,height:20,borderRadius:2,background:catDef?.color||C.textMuted,flexShrink:0}}/>
                              <div>
                                <span style={{color:C.white,fontWeight:600}}>{ex.name}</span>
                                <div style={{display:'flex',gap:4,marginTop:2}}>
                                  {isCustom&&<span style={{fontSize:9,background:'rgba(232,184,75,0.15)',color:C.gold,border:'1px solid rgba(232,184,75,0.3)',borderRadius:3,padding:'1px 4px',fontWeight:700}}>custom</span>}
                                  {hasOverride&&<span style={{fontSize:9,background:'rgba(88,166,255,0.15)',color:C.blue,border:'1px solid rgba(88,166,255,0.3)',borderRadius:3,padding:'1px 4px',fontWeight:700}}>edited</span>}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td style={{padding:'10px 12px'}}><span style={{color:catDef?.color||C.textMuted,fontSize:11}}>{ex.category}</span></td>
                          <td style={{padding:'10px 12px'}}>
                            <span style={{display:'inline-flex',alignItems:'center',gap:4,fontSize:11,color:cnsDef.text}}>
                              <span style={{width:6,height:6,borderRadius:'50%',background:cnsDef.dot,display:'inline-block'}}/>
                              {ex.cns}
                            </span>
                          </td>
                          <td style={{padding:'10px 12px',color:C.textMuted,fontSize:11}}>{ex.pattern}</td>
                          <td style={{padding:'10px 12px'}}>
                            {hasVideo?<a href={exerciseVideos[ex.id]} target="_blank" rel="noopener noreferrer" style={{fontSize:11,color:C.blue}}>View</a>:<span style={{fontSize:11,color:C.textDim}}>—</span>}
                          </td>
                          <td style={{padding:'10px 12px'}}>
                            <div style={{display:'flex',gap:6}}>
                              <button onClick={()=>startEdit(ex)} style={{...S.btn(),fontSize:10,padding:'4px 8px'}}>Edit</button>
                              {isCustom&&<button onClick={()=>deleteCustomExercise(ex.id)} style={{...S.btn(),fontSize:10,padding:'4px 8px',background:'rgba(248,81,73,0.1)',color:C.red,border:'1px solid rgba(248,81,73,0.3)'}}>Delete</button>}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        </main>
      </div>

      {showPicker&&(
        <div style={{position:'fixed' as const,inset:0,background:'rgba(0,0,0,0.85)',zIndex:100,display:'flex',alignItems:'center',justifyContent:'center',padding:20}}>
          <div style={{background:C.bg2,border:`1px solid ${C.border}`,borderRadius:12,width:'100%',maxWidth:580,maxHeight:'82vh',display:'flex',flexDirection:'column' as const}}>
            <div style={{padding:'14px 18px',borderBottom:`1px solid ${C.border}`,display:'flex',justifyContent:'space-between',alignItems:'center',flexShrink:0}}>
              <div>
                <div style={{fontSize:14,fontWeight:700,color:C.white}}>{editingProgramItem?'Edit Exercise':'Add Exercise'}</div>
                {pickerCell&&<div style={{fontSize:11,color:C.textMuted,marginTop:2}}>{pickerCell.day} · <span style={{color:CAT_MAP[pickerCell.cat]?.color||C.textMuted}}>{pickerCell.cat}</span></div>}
              </div>
              <button onClick={()=>{setShowPicker(false);setAddForm(null);setShowCustomForm(false);setEditingProgramItem(null);setAddError('')}} style={{background:'transparent',border:'none',color:C.textMuted,fontSize:18,cursor:'pointer',lineHeight:1}}>x</button>
            </div>
            {!addForm&&(
              <>
                <div style={{padding:'10px 14px',borderBottom:`1px solid ${C.border}`,display:'flex',gap:8,flexWrap:'wrap' as const,flexShrink:0}}>
                  <input style={{flex:1,background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 10px',fontSize:13,color:C.text,outline:'none',minWidth:120}} placeholder="Search exercises..." value={pickerSearch} onChange={e=>setPickerSearch(e.target.value)} autoFocus/>
                  <select style={{background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 10px',fontSize:12,color:C.text,outline:'none'}} value={pickerCNS} onChange={e=>setPickerCNS(e.target.value)}>
                    <option value="All">All CNS</option>
                    <option value="High">High</option>
                    <option value="Moderate">Moderate</option>
                    <option value="Low">Low</option>
                  </select>
                  <select style={{background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 10px',fontSize:12,color:C.text,outline:'none'}} value={pickerCat} onChange={e=>setPickerCat(e.target.value)}>
                    <option value="All">All Categories</option>
                    {CATEGORIES.map(c=><option key={c.key} value={c.key}>{c.key}</option>)}
                  </select>
                </div>
                <div style={{padding:'6px 14px',fontSize:10,color:C.textDim,borderBottom:`1px solid ${C.border}`,flexShrink:0}}>{filteredExercises.length} exercises</div>
                <div style={{overflowY:'auto' as const,flex:1}}>
                  {filteredExercises.map(ex=>{
                    const catColor=CAT_MAP[ex.category]?.color||C.textMuted
                    const cnsCol=CNS_COLORS[ex.cns]||CNS_COLORS['Low']
                    const prescription=lookupPrescription(ex.name,parsedPrinciples)
                    const hasVideo=!!exerciseVideos[ex.id]
                    const isCustom=ex.id.startsWith('custom_')
                    return(
                      <div key={ex.id} onClick={()=>{const p=lookupPrescription(ex.name,parsedPrinciples);setVideoInput(exerciseVideos[ex.id]||'');setAddForm({exercise:ex,sets:p?.sets||'3',reps:p?.reps||'4',load:p?.load||'',notes:'',ss:''})}} style={{padding:'10px 14px',cursor:'pointer',borderBottom:`1px solid ${C.border}`,display:'flex',alignItems:'center',gap:10}}>
                        <div style={{width:3,height:32,borderRadius:2,background:catColor,flexShrink:0}}/>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:3}}>
                            <span style={{fontSize:13,fontWeight:600,color:C.white}}>{ex.name}</span>
                            {isCustom&&<span style={{fontSize:9,background:'rgba(232,184,75,0.15)',color:C.gold,border:'1px solid rgba(232,184,75,0.3)',borderRadius:4,padding:'1px 5px',fontWeight:700}}>custom</span>}
                            {prescription&&<span style={{fontSize:9,background:'rgba(57,211,83,0.15)',color:C.teal,border:'1px solid rgba(57,211,83,0.3)',borderRadius:4,padding:'1px 5px',fontWeight:700}}>prescribed</span>}
                            {hasVideo&&<span style={{fontSize:9,background:'rgba(88,166,255,0.15)',color:C.blue,border:'1px solid rgba(88,166,255,0.3)',borderRadius:4,padding:'1px 5px',fontWeight:700}}>video</span>}
                          </div>
                          <div style={{display:'flex',gap:6,alignItems:'center'}}>
                            <span style={{fontSize:10,color:cnsCol.text}}>{ex.cns} CNS</span>
                            <span style={{fontSize:10,color:catColor}}>{ex.category}</span>
                            {prescription&&<span style={{fontSize:10,color:C.gold,fontWeight:600}}>{prescription.sets}x{prescription.reps}{prescription.load?` @ ${prescription.load}%`:''}</span>}
                          </div>
                        </div>
                        <span style={{fontSize:11,color:C.textDim,flexShrink:0}}>Add</span>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
            {addForm&&(
              <div style={{padding:18,overflowY:'auto' as const,flex:1}}>
                <button onClick={()=>{setAddForm(null);setEditingProgramItem(null)}} style={{background:'transparent',border:'none',color:C.textMuted,cursor:'pointer',fontSize:12,marginBottom:14}}>Back to library</button>
                <div style={{marginBottom:14,padding:'12px 14px',background:CAT_MAP[addForm.exercise.category]?.bg||C.bg3,border:`1px solid ${CAT_MAP[addForm.exercise.category]?.border||C.border}`,borderRadius:8,borderLeft:`4px solid ${CAT_MAP[addForm.exercise.category]?.color||C.textMuted}`}}>
                  <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:4}}>{addForm.exercise.name}</div>
                  <div style={{display:'flex',gap:8,alignItems:'center',marginBottom:6}}>
                    <span style={{fontSize:10,color:CNS_COLORS[addForm.exercise.cns]?.text}}>{addForm.exercise.cns} CNS</span>
                    <span style={{fontSize:10,color:CAT_MAP[addForm.exercise.category]?.color||C.textMuted}}>{addForm.exercise.category}</span>
                  </div>
                  {addForm.exercise.description&&<div style={{fontSize:11,color:C.textMuted,lineHeight:1.6}}>{addForm.exercise.description}</div>}
                </div>
                {lookupPrescription(addForm.exercise.name,parsedPrinciples)&&(
                  <div style={{marginBottom:12,padding:'7px 10px',background:'rgba(57,211,83,0.08)',border:'1px solid rgba(57,211,83,0.25)',borderRadius:6,fontSize:11,color:C.teal}}>Auto-filled from your Training Principles</div>
                )}
                <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:10,marginBottom:12}}>
                  {[{label:'Sets',key:'sets',placeholder:'3'},{label:'Reps',key:'reps',placeholder:'4'},{label:'Load %',key:'load',placeholder:'80'}].map(f=>(
                    <div key={f.key}>
                      <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>{f.label}</label>
                      <input type="number" style={{width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'8px 10px',fontSize:15,fontWeight:600,color:C.white,boxSizing:'border-box' as const,outline:'none'}} placeholder={f.placeholder} value={(addForm as any)[f.key]} onChange={e=>setAddForm((prev:any)=>({...prev,[f.key]:e.target.value}))}/>
                    </div>
                  ))}
                </div>
                <div style={{marginBottom:12}}>
                  <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Superset (optional)</label>
                  <input style={{width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'8px 10px',fontSize:13,color:C.text,boxSizing:'border-box' as const,outline:'none'}} placeholder="e.g. A1, then A2 on the exercise it pairs with" value={addForm.ss||''} onChange={e=>setAddForm((prev:Record<string,unknown>)=>({...prev,ss:e.target.value}))}/>
                </div>
                <div style={{marginBottom:12}}>
                  <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>Coaching Note (optional)</label>
                  <input style={{width:'100%',background:C.bg3,border:`1px solid ${C.border}`,borderRadius:6,padding:'8px 10px',fontSize:13,color:C.text,boxSizing:'border-box' as const,outline:'none'}} placeholder="e.g. slow eccentric, 3 sec down..." value={addForm.notes} onChange={e=>setAddForm((prev:any)=>({...prev,notes:e.target.value}))}/>
                </div>
                <div style={{marginBottom:16}}>
                  <label style={{fontSize:10,color:C.textMuted,fontWeight:600,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:4,display:'block'}}>
                    Video URL {exerciseVideos[addForm.exercise.id]&&<span style={{color:C.teal,fontWeight:400}}>· already saved</span>}
                  </label>
                  <div style={{display:'flex',gap:8}}>
                    <input style={{flex:1,background:C.bg3,border:`1px solid ${exerciseVideos[addForm.exercise.id]?'rgba(57,211,83,0.4)':C.border}`,borderRadius:6,padding:'8px 10px',fontSize:13,color:C.text,boxSizing:'border-box' as const,outline:'none'}} placeholder="https://youtube.com/watch?v=..." value={videoInput} onChange={e=>setVideoInput(e.target.value)}/>
                    {videoInput.trim()&&<button onClick={()=>saveVideo(addForm.exercise.id,videoInput)} style={{...S.btn(),background:'rgba(88,166,255,0.1)',color:C.blue,border:'1px solid rgba(88,166,255,0.3)'}}>{videoSaved?'Saved!':'Save'}</button>}
                  </div>
                  {exerciseVideos[addForm.exercise.id]&&<a href={exerciseVideos[addForm.exercise.id]} target="_blank" rel="noopener noreferrer" style={{fontSize:11,color:C.blue,display:'block',marginTop:4}}>View saved video</a>}
                </div>
                <div style={{background:C.bg3,borderRadius:8,padding:'10px 14px',marginBottom:16,fontSize:12,color:C.textMuted}}>
                  Will add: <span style={{color:C.gold,fontWeight:600}}>{addForm.exercise.name} {addForm.sets}x{addForm.reps}{addForm.load?` @ ${addForm.load}%`:''}{addForm.notes?` - ${addForm.notes}`:''}</span>
                </div>
                {addError&&<div style={{background:'rgba(248,81,73,0.1)',border:`1px solid ${C.red}`,borderRadius:8,padding:'10px 14px',marginBottom:12,color:C.red,fontSize:12}}>{addError}</div>}
                <button style={{...S.btn('gold'),width:'100%',padding:'12px',fontSize:14,textAlign:'center' as const}} onClick={confirmAddExercise}>
                  {editingProgramItem?'Save Changes':`Add to ${pickerCell?.day} - ${pickerCell?.cat}`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    {coachNoteModal&&(
      <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:9999,display:'flex',alignItems:'center',justifyContent:'center'}} onClick={()=>setCoachNoteModal(false)}>
        <div style={{background:'#1a1a2e',border:'1px solid rgba(255,255,255,0.1)',borderRadius:12,padding:24,width:480,maxWidth:'90vw'}} onClick={e=>e.stopPropagation()}>
          <div style={{fontSize:15,fontWeight:700,color:'#fff',marginBottom:4}}>Anything about this guy this week?</div>
          <div style={{fontSize:12,color:'#888',marginBottom:12}}>Soreness, a good bullpen, something you noticed — optional. Not saved anywhere; just goes into this one prompt.</div>
          <textarea
            autoFocus
            style={{width:'100%',height:100,background:'#0d0d1a',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'10px 12px',fontSize:13,color:'#fff',outline:'none',resize:'vertical' as const,boxSizing:'border-box' as const}}
            placeholder="e.g. mentioned some elbow soreness Tuesday, nothing major but keep an eye on it..."
            value={coachNoteText}
            onChange={e=>setCoachNoteText(e.target.value)}
          />
          <div style={{display:'flex',gap:8,marginTop:12}}>
            <button onClick={()=>{setCoachNoteModal(false);buildPrompt('')}} style={{flex:1,background:'transparent',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'10px',fontSize:13,color:'#888',cursor:'pointer'}}>Skip</button>
            <button onClick={()=>{setCoachNoteModal(false);buildPrompt(coachNoteText)}} style={{flex:2,background:'rgba(232,184,75,0.15)',border:'1px solid rgba(232,184,75,0.4)',borderRadius:8,padding:'10px',fontSize:13,color:'#e8b84b',cursor:'pointer'}}>Generate Prompt</button>
          </div>
        </div>
      </div>
    )}
    {exerciseImportModal&&(
      <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:9999,display:'flex',alignItems:'center',justifyContent:'center'}} onClick={()=>setExerciseImportModal(false)}>
        <div style={{background:'#1a1a2e',border:'1px solid rgba(255,255,255,0.1)',borderRadius:12,padding:24,width:560,maxWidth:'90vw'}} onClick={e=>e.stopPropagation()}>
          <div style={{fontSize:15,fontWeight:700,color:'#fff',marginBottom:4}}>Bulk Import Exercises</div>
          <div style={{fontSize:12,color:'#888',marginBottom:12}}>Paste exercises in the format, one per line:<br/><span style={{color:'#58a6ff',fontFamily:'monospace',fontSize:11}}>Name | Category | Pattern | CNS | Description</span><br/>Category must be one of the 7 program categories. CNS must be High, Moderate, or Low. Rows that don't match get flagged below, not silently skipped.</div>
          <textarea
            style={{width:'100%',height:220,background:'#0d0d1a',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'10px 12px',fontSize:12,color:'#fff',outline:'none',resize:'vertical' as const,boxSizing:'border-box' as const,fontFamily:'monospace'}}
            placeholder={`Banded Hip Hinge | Accessory | Hinge | Low | Band around hips, hinge back against resistance...
Trap Bar Jump | Main Exercises | Squat | High | Explosive jump holding empty trap bar...`}
            value={exerciseImportText}
            onChange={e=>setExerciseImportText(e.target.value)}
          />
          {exerciseImportResult&&<div style={{fontSize:12,color:exerciseImportResult.startsWith('✅')?'#39d353':'#f0883e',marginTop:8,lineHeight:1.5}}>{exerciseImportResult}</div>}
          <div style={{display:'flex',gap:8,marginTop:12}}>
            <button onClick={()=>{setExerciseImportModal(false);setExerciseImportResult(null);setExerciseImportText('')}} style={{flex:1,background:'transparent',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'10px',fontSize:13,color:'#888',cursor:'pointer'}}>Cancel</button>
            <button onClick={()=>bulkImportExercises(exerciseImportText)} disabled={!exerciseImportText.trim()||exerciseImportSaving} style={{flex:2,background:exerciseImportText.trim()?'rgba(88,166,255,0.15)':'rgba(255,255,255,0.05)',border:`1px solid ${exerciseImportText.trim()?'rgba(88,166,255,0.4)':'rgba(255,255,255,0.1)'}`,borderRadius:8,padding:'10px',fontSize:13,color:exerciseImportText.trim()?'#58a6ff':'#555',cursor:exerciseImportText.trim()?'pointer':'not-allowed'}}>
              {exerciseImportSaving?'Importing...':'Import Exercises'}
            </button>
          </div>
        </div>
      </div>
    )}
    {importModal&&(
      <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:9999,display:'flex',alignItems:'center',justifyContent:'center'}} onClick={()=>setImportModal(false)}>
        <div style={{background:'#1a1a2e',border:'1px solid rgba(255,255,255,0.1)',borderRadius:12,padding:24,width:480,maxWidth:'90vw'}} onClick={e=>e.stopPropagation()}>
          <div style={{fontSize:15,fontWeight:700,color:'#fff',marginBottom:4}}>Import Program</div>
          <div style={{fontSize:12,color:'#888',marginBottom:12}}>Paste program text in the format:<br/><span style={{color:'#58a6ff',fontFamily:'monospace',fontSize:11}}>MONDAY | Category | Exercise Name | Sets x Reps @ Load%</span><br/><span style={{fontSize:11,color:'#7d8590'}}>Supersets: add a last field, A1 then A2 (B1, B2 for the next pair). Or write A1. in front of the name.</span></div>
          <textarea
            style={{width:'100%',height:220,background:'#0d0d1a',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'10px 12px',fontSize:12,color:'#fff',outline:'none',resize:'vertical' as const,boxSizing:'border-box' as const,fontFamily:'monospace'}}
            placeholder={`MONDAY
Main Exercises | Trap Bar Deadlift | 4 x 4 @ 70%
Speed/Power | Depth Jump | 4 x 3

TUESDAY
Accessory | Single Arm DB Row | 3 x 6 @ 70%`}
            value={importText}
            onChange={e=>setImportText(e.target.value)}
          />
          {importResult&&<div style={{fontSize:12,color:importResult.startsWith('✅')?'#39d353':'#f0883e',marginTop:8,lineHeight:1.5}}>{importResult}</div>}
          <div style={{display:'flex',gap:8,marginTop:12}}>
            <button onClick={()=>{setImportModal(false);setImportResult(null);setImportText('')}} style={{flex:1,background:'transparent',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'10px',fontSize:13,color:'#888',cursor:'pointer'}}>Cancel</button>
            <button onClick={()=>parseAndImportProgram(importText)} disabled={!importText.trim()||importSaving} style={{flex:2,background:importText.trim()?'rgba(88,166,255,0.15)':'rgba(255,255,255,0.05)',border:`1px solid ${importText.trim()?'rgba(88,166,255,0.4)':'rgba(255,255,255,0.1)'}`,borderRadius:8,padding:'10px',fontSize:13,color:importText.trim()?'#58a6ff':'#555',cursor:importText.trim()?'pointer':'not-allowed'}}>
              {importSaving?'Importing...':'Import into Program'}
            </button>
          </div>
        </div>
      </div>
    )}
    {copyModal&&(
      <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:9999,display:'flex',alignItems:'center',justifyContent:'center'}} onClick={()=>setCopyModal(null)}>
        <div style={{background:'#1a1a2e',border:'1px solid rgba(255,255,255,0.1)',borderRadius:12,padding:24,minWidth:320,maxWidth:400}} onClick={e=>e.stopPropagation()}>
          <div style={{fontSize:15,fontWeight:700,color:'#fff',marginBottom:4}}>Copy Exercise</div>
          <div style={{fontSize:12,color:'#888',marginBottom:16}}>{copyModal.ex.name} · {copyModal.ex.sets}x{copyModal.ex.reps}{copyModal.ex.load?` @ ${copyModal.ex.load}%`:''}</div>
          <div style={{marginBottom:12}}>
            <div style={{fontSize:11,color:'#888',marginBottom:4}}>Copy to Pitcher</div>
            <select value={copyToPitcher?.id||''} onChange={e=>setCopyToPitcher(pitchers.find((p:any)=>p.id===e.target.value)||null)} style={{width:'100%',background:'#0d0d1a',border:'1px solid rgba(255,255,255,0.1)',borderRadius:6,padding:'8px 10px',fontSize:13,color:'#fff',outline:'none'}}>
              <option value=''>Select pitcher...</option>
              {pitchers.filter((p:any)=>p.id!==selected?.id).map((p:any)=>(
                <option key={p.id} value={p.id}>{p.full_name}</option>
              ))}
            </select>
          </div>
          <div style={{marginBottom:12}}>
            <div style={{fontSize:11,color:'#888',marginBottom:4}}>Day</div>
            <select value={copyToDay} onChange={e=>setCopyToDay(e.target.value)} style={{width:'100%',background:'#0d0d1a',border:'1px solid rgba(255,255,255,0.1)',borderRadius:6,padding:'8px 10px',fontSize:13,color:'#fff',outline:'none'}}>
              <option value=''>Select day...</option>
              {['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(d=>(
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div style={{marginBottom:20}}>
            <div style={{fontSize:11,color:'#888',marginBottom:4}}>Category</div>
            <select value={copyToCat} onChange={e=>setCopyToCat(e.target.value)} style={{width:'100%',background:'#0d0d1a',border:'1px solid rgba(255,255,255,0.1)',borderRadius:6,padding:'8px 10px',fontSize:13,color:'#fff',outline:'none'}}>
              <option value=''>Select category...</option>
              {CATEGORY_ORDER.map(c=>(
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div style={{display:'flex',gap:8}}>
            <button onClick={()=>setCopyModal(null)} style={{flex:1,background:'transparent',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'10px',fontSize:13,color:'#888',cursor:'pointer'}}>Cancel</button>
            <button onClick={()=>copyExerciseToPitcher(copyModal.ex,copyToPitcher,copyToDay,copyToCat)} disabled={!copyToPitcher||!copyToDay||!copyToCat||copySaving} style={{flex:2,background:copyToPitcher&&copyToDay&&copyToCat?'rgba(57,211,83,0.15)':'rgba(255,255,255,0.05)',border:`1px solid ${copyToPitcher&&copyToDay&&copyToCat?'rgba(57,211,83,0.4)':'rgba(255,255,255,0.1)'}`,borderRadius:8,padding:'10px',fontSize:13,color:copyToPitcher&&copyToDay&&copyToCat?'#39d353':'#555',cursor:copyToPitcher&&copyToDay&&copyToCat?'pointer':'not-allowed'}}>
              {copySaving?'Copying...':'Copy Exercise'}
            </button>
          </div>
        </div>
      </div>
    )}
    {cmjModal&&selected&&(
      <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:9999,display:'flex',alignItems:'center',justifyContent:'center'}} onClick={()=>{setCmjModal(false);setCmjEditingId(null)}}>
        <div style={{background:C.bg2,border:`1px solid ${C.border}`,borderRadius:12,padding:24,width:600,maxWidth:'94vw',maxHeight:'90vh',overflowY:'auto' as const}} onClick={e=>e.stopPropagation()}>
          <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:4}}>{cmjEditingId?'Edit CMJ':'Log CMJ'} — {selected.full_name}</div>
          <div style={{fontSize:12,color:C.textMuted,marginBottom:16}}>{cmjEditingId?'Correcting a previously logged test. Re-check the frame timestamps and recalculate.':'Film at 240fps, scrub in Photos app, enter timestamps below.'}</div>

          <div style={{marginBottom:16}}>
            <JumpVideoTool autoSuggest history={cmjResults.filter(r=>r.jump_height_in!=null).map(r=>({date:r.test_date,heightIn:r.jump_height_in}))} onApply={(t:CmjFormTimes)=>{setCmjForm(f=>({...f,...t}));setCmjCalc(null);setCmjErr('')}}/>
          </div>

          <div style={{fontSize:11,color:C.textMuted,fontWeight:600,marginBottom:6,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Date</div>
          <input type="date" style={{...S.input,marginBottom:12}} value={cmjForm.date} onChange={e=>setCmjForm(f=>({...f,date:e.target.value}))}/>

          <div style={{fontSize:11,color:C.textMuted,fontWeight:600,marginBottom:6,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>Body Weight</div>
          <div style={{display:'flex',gap:8,marginBottom:12}}>
            <input type="text" inputMode="numeric" pattern="[0-9]*" style={{...S.input,flex:1}} placeholder="e.g. 195" value={cmjForm.bodyweight} onChange={e=>setCmjForm(f=>({...f,bodyweight:e.target.value}))}/>
            <select style={{...S.input,width:80}} value={cmjForm.weightUnit} onChange={e=>setCmjForm(f=>({...f,weightUnit:e.target.value}))}><option value="lbs">lbs</option><option value="kg">kg</option></select>
          </div>

          <div style={{fontSize:11,color:C.textMuted,fontWeight:600,marginBottom:6,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>FPS</div>
          <select style={{...S.input,marginBottom:12}} value={cmjForm.fps} onChange={e=>setCmjForm(f=>({...f,fps:e.target.value}))}>
            <option value="240">240 FPS (iPhone)</option><option value="120">120 FPS</option><option value="60">60 FPS</option><option value="480">480 FPS</option><option value="30">30 FPS (Real Time)</option>
          </select>

          {[{key:'startTime',label:'Start Time'},{key:'bottomTime',label:'Bottom of Loading Phase',optional:true},{key:'takeoffTime',label:'Takeoff Time'},{key:'landingTime',label:'Landing Time'},{key:'stabilizationTime',label:'Landing Stabilization',optional:true},{key:'uprightTime',label:'Return to Upright',optional:true}].map(f=>(
            <div key={f.key}>
              <div style={{fontSize:11,color:C.textMuted,fontWeight:600,marginBottom:6,textTransform:'uppercase' as const,letterSpacing:'0.5px'}}>{f.label}{f.optional&&<span style={{textTransform:'none' as const,fontWeight:400}}> (optional)</span>}</div>
              <input type="text" style={{...S.input,marginBottom:12}} placeholder="e.g. 0:03.20" value={(cmjForm as any)[f.key]} onChange={e=>setCmjForm(fm=>({...fm,[f.key]:e.target.value}))}/>
            </div>
          ))}

          {cmjErr&&<div style={{color:C.red,fontSize:13,marginBottom:12,padding:'10px',background:C.redBg,borderRadius:8}}>{cmjErr}</div>}

          {!cmjCalc?(
            <div style={{display:'flex',gap:8}}>
              <button onClick={()=>{setCmjModal(false);setCmjEditingId(null)}} style={{...S.btn(),flex:1}}>Cancel</button>
              <button onClick={calcCoachCMJ} style={{...S.btn('gold'),flex:2}}>Calculate</button>
            </div>
          ):(
            <div>
              <div style={{background:C.purpleBg,border:'1px solid rgba(163,113,247,0.3)',borderRadius:8,padding:12,marginBottom:12,textAlign:'center'}}>
                <div style={{fontSize:9,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:2}}>Model-Predicted Velocity Ceiling</div>
                <div style={{fontSize:28,fontWeight:700,color:C.white}}>{cmjCalc.estimatedVelocity.toFixed(1)}<span style={{fontSize:13,color:C.textMuted,fontWeight:400}}> mph</span></div>
                <div style={{fontSize:10,color:C.textMuted,marginTop:2}}>Video-estimated, not a measurement -- roughly the hardest this jump profile predicts, exceeded only ~{cmjCalc.estimatedVelocityExceedancePct}% of the time</div>
                <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:8,marginTop:10}}>
                  {[{l:'Jump Height',v:`${cmjCalc.jumpHeightIn.toFixed(1)} in`},{l:'RSI-Mod',v:cmjCalc.rsiMod.toFixed(2)},{l:'PP/kg',v:`${cmjCalc.peakPowerPerKg.toFixed(1)} W/kg`}].map(m=>(
                    <div key={m.l} style={{background:'rgba(0,0,0,0.2)',borderRadius:6,padding:'6px 8px'}}>
                      <div style={{fontSize:9,color:C.textMuted}}>{m.l}</div>
                      <div style={{fontSize:13,fontWeight:700,color:C.white}}>{m.v}</div>
                    </div>
                  ))}
                </div>
              </div>
              {(cmjCalc.eccentricDurationSec!=null||cmjCalc.concentricDurationSec!=null||cmjCalc.landingStabilizationSec!=null||cmjCalc.returnToUprightSec!=null)&&(
                <div style={{background:'rgba(0,0,0,0.15)',borderRadius:8,padding:12,marginBottom:12}}>
                  <div style={{fontSize:9,color:C.textMuted,textTransform:'uppercase' as const,letterSpacing:'0.5px',marginBottom:8}}>Video-Derived Timing (timing only -- not force)</div>
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
                    {[{l:'Eccentric Duration',v:cmjCalc.eccentricDurationSec,u:'s',digits:2},{l:'Concentric Duration',v:cmjCalc.concentricDurationSec,u:'s',digits:2},{l:'Landing Stabilization',v:cmjCalc.landingStabilizationSec,u:'s',digits:2},{l:'Return to Upright',v:cmjCalc.returnToUprightSec,u:'s',digits:2},{l:'Concentric Impulse (full phase)',v:cmjCalc.concentricImpulseNs,u:' N·s',digits:0}].filter(m=>m.v!=null).map(m=>(
                      <div key={m.l} style={{background:'rgba(0,0,0,0.2)',borderRadius:6,padding:'6px 8px'}}>
                        <div style={{fontSize:9,color:C.textMuted}}>{m.l}</div>
                        <div style={{fontSize:13,fontWeight:700,color:C.white}}>{m.v.toFixed(m.digits)}{m.u}</div>
                      </div>
                    ))}
                  </div>
                  {cmjCalc.concentricImpulseNs!=null&&<div style={{fontSize:9,color:C.textDim,marginTop:8}}>Concentric Impulse is a physics estimate across the whole push, not CI-100 (which needs a force plate and measures only the first 100ms).</div>}
                </div>
              )}
              <div style={{display:'flex',gap:8}}>
                <button onClick={()=>setCmjCalc(null)} style={{...S.btn(),flex:1}}>Back</button>
                <button onClick={saveCoachCMJ} disabled={cmjSaving} style={{...S.btn('gold'),flex:2}}>{cmjSaving?'Saving...':cmjEditingId?'Save Correction':'Save to Profile'}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    )}
    </div>
  )
}
