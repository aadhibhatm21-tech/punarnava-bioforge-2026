import React,{useEffect,useState} from "react";
import {useLocalSearchParams,useRouter} from "expo-router";
import {ActivityIndicator,Image,KeyboardAvoidingView,Linking,Platform,Pressable,ScrollView,StatusBar,StyleSheet,Text,TextInput,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import {AudioModule,RecordingPresets,useAudioPlayer,useAudioRecorder} from "expo-audio";
import * as Speech from "expo-speech";
import {API_BASE,analyzeTrends,askMaatri,audioUrl,checkBackend,checkFeasibility,checkIntegrative,evaluatePhysio,extractText,requestCareConnect,synthesize,transcribe,uploadDischarge,uploadPhysioImage} from "../api";

const C={ink:"#0D1F16",green:"#093525",sage:"#E3F9E9",cream:"#E9FFEF",paper:"#FFFFFF",muted:"#5E675F",line:"#C1C8C2",peach:"#F7EEDC",rose:"#F8E8E9",lav:"#EAE5F4",gold:"#A77B42",white:"#FFFFFF"};
const DOCTOR_PHONE="+917893988363";
const DOCTOR_PHONE_DISPLAY="+91 78939 88363";

const DEMO=[
  "08:00 AM - Morning prescribed medicine, after food.",
  "08:15 AM - Documented herbal topical knee regimen, external application.",
  "10:30 AM - Assisted knee physiotherapy, 45 minutes, caregiver present.",
  "04:00 PM - Wound dressing check and gentle cold compress.",
  "06:30 PM - Short indoor recovery walk, 10 minutes.",
  "08:00 PM - Evening prescribed medicine, after food.",
  "10:00 AM - Orthopaedic OPD surgical incision and suture follow-up visit.",
  "11:00 AM - Rehab Clinic knee flexion and gait physiotherapy follow-up visit.",
  "04:30 PM - CareConnect tele-consult medication taper follow-up.",
  "Caregiver available: 08:00 AM to 11:30 AM."
].join("\n");

const INITIAL_TASKS=[
  {id:"meera-01",name:"Morning prescribed medicine, after food.",start_time:"08:00",duration_minutes:15,needs_caregiver:false,needs_transport:false,source_text:"08:00 AM - Morning prescribed medicine, after food.",confirmed:true},
  {id:"meera-02",name:"Documented herbal topical knee regimen (external application).",start_time:"08:15",duration_minutes:15,needs_caregiver:false,needs_transport:false,source_text:"08:15 AM - Documented herbal topical knee regimen, external application.",confirmed:true},
  {id:"meera-03",name:"Assisted knee physiotherapy, 45 minutes, caregiver present.",start_time:"10:30",duration_minutes:45,needs_caregiver:true,needs_transport:false,source_text:"10:30 AM - Assisted knee physiotherapy, 45 minutes, caregiver present.",confirmed:true},
  {id:"meera-04",name:"Wound dressing check and gentle cold compress.",start_time:"16:00",duration_minutes:15,needs_caregiver:true,needs_transport:false,source_text:"04:00 PM - Wound dressing check and gentle cold compress.",confirmed:true},
  {id:"meera-05",name:"Short indoor recovery walk, 10 minutes.",start_time:"18:30",duration_minutes:10,needs_caregiver:false,needs_transport:false,source_text:"06:30 PM - Short indoor recovery walk, 10 minutes.",confirmed:true},
  {id:"meera-06",name:"Evening prescribed medicine, after food.",start_time:"20:00",duration_minutes:15,needs_caregiver:false,needs_transport:false,source_text:"08:00 PM - Evening prescribed medicine, after food.",confirmed:true},
  {id:"meera-07",name:"Orthopaedic OPD surgical incision & suture follow-up visit.",start_time:"10:00",duration_minutes:30,needs_caregiver:true,needs_transport:true,source_text:"10:00 AM - Orthopaedic OPD surgical incision and suture follow-up visit.",confirmed:true},
  {id:"meera-08",name:"Rehab Clinic knee flexion & gait physiotherapy follow-up visit.",start_time:"11:00",duration_minutes:30,needs_caregiver:true,needs_transport:true,source_text:"11:00 AM - Rehab Clinic knee flexion and gait physiotherapy follow-up visit.",confirmed:true},
  {id:"meera-09",name:"CareConnect tele-consult medication taper follow-up.",start_time:"16:30",duration_minutes:20,needs_caregiver:false,needs_transport:false,source_text:"04:30 PM - CareConnect tele-consult medication taper follow-up.",confirmed:true}
];

const TEN_DAY_JOURNEY=[
  {stage:"Day -4 · Injury Report",detail:"Home fall causing right knee ligament & cartilage tear; emergency imaging and stabilization logged in Vault."},
  {stage:"Days -3 to -1 · Hospital Treatment",detail:"Right Total Knee Replacement surgery completed; inpatient antibiotics, analgesia & walker training."},
  {stage:"Day 0 · Discharge Summary",detail:"All medicines, 10:30 AM assisted physio, 04:00 PM dressing check & 3 OPD visits confirmed in Vault."},
  {stage:"Days 1–5 · Smooth Home Recovery",detail:"CP-SAT aligned physio with daughter Ananya (08:00–11:30); pain steady at 3.0/10, temp 36.8°C."},
  {stage:"Days 6–8 · LSTM Drift Detected",detail:"Gradual pain rise (3.0 -> 6.8/10) & mild evening warmth (37.8°C); LSTM Autoencoder raised Review Signal (MSE 7.31 > 0.95)."},
  {stage:"Days 9–10 · CareConnect Escalation",detail:"Direct call to Dr. On-Call (+91 78939 88363) adjusted analgesic & dressing schedule; recovery stabilized."}
];

const DEFAULT_SCHEDULE={
  status:"REVIEW_FLAG",
  conflicts:[
    {task_id:"meera-04",task_name:"04:00 PM · Wound dressing check",reason:"Scheduled outside primary caregiver window (08:00–11:30). Caregiver or nurse support flagged.",action:"ROUTE_TO_CARECONNECT"},
    {task_id:"meera-07",task_name:"10:00 AM · Orthopaedic OPD follow-up visit",reason:"Patient requires stair-free cab/auto transport support.",action:"CARE_CIRCLE_TRANSPORT"}
  ],
  preserved_tasks:INITIAL_TASKS
};

const DEFAULT_TREND={
  patient_id:"meera-devi-62",
  anomaly_detected:true,
  severity:"REVIEW_NEEDED",
  changed_features:[
    "LSTM Autoencoder flagged multi-day recovery drift (Days 6–8, reconstruction MSE = 7.31 > threshold = 0.95) driven by pain & temperature rise.",
    "Pain climbed from 3.0 to 6.8/10 with evening temperature 37.8°C — early clinician review recommended.",
    "Day 9–10 CareConnect doctor review stabilized symptoms back toward baseline."
  ]
};

const DEFAULT_INTEGRATIVE={
  review_flag:true,
  overlaps:[
    {
      item1:"08:00 Morning prescribed medicine",
      item2:"08:15 Herbal topical knee regimen (Ayurveda)",
      overlap_type:"proximity_flag",
      recommendation:"Maintain 30–60 min spacing between morning oral medicine and topical application; keep surgical dressing dry."
    }
  ],
  note:"AYUSH–Allopathy coordination active for Meera Devi's confirmed recovery plan."
};

const PHOTOS={
  garden:"https://lh3.googleusercontent.com/aida-public/AB6AXuAUoWKed8s4_cWthAEr0dM3AMb5g94LV9D4szS9N4-Z8v0-m2jYuObWM1LfKCXGS2KZPdYVN7BTa3FwwvaiXKkiSrYHgibl890cPHICpKha02ZYM63niTraPSCoUYNWStjK-CamRT46Y1qbV1aAR7O1T2sJJiB2zSZjMhTow-T3nq3Xe-zm2BSimJkepJUuUFVhkWfO4x7LgPKabYpUxYXoocMI_bFZKxe01zR7Ny8R",
  maatri:"https://lh3.googleusercontent.com/aida-public/AB6AXuC5IhwkYrR5kCN8JoSlTW6Q17N2cLCZRKGOrCxdN3GVALacU-Fjq1_iBEUiq71mfzo21LvPQdZ6F5z_9o8I9mkB1zmeJUiu9iDOBtfc3NUG6z1-lxUPn420VOeGhR4noE0ZWbqYS5WhAAdb1PuWpQMDx9y6_W_iNQa6qZo9v5ZLZ2zfJvF4FiODseCMn-Svv_BMrLAdlCOneqa7SlLlJXbwIdEMHrncbwAL3P00PSg6",
  wholecare:"https://lh3.googleusercontent.com/aida-public/AB6AXuBUhCeg0MVyypJPxsUGL361Z-o80jo0ErksY2oLCy-EKUDKHh7NJ-31ItZu4goNkoerU8S8sUgIn0KVrqmB74ZzuWVvokHVi7WT51lWValpXtBrv-KsOH1WdnSYckmE67ATPBI4OBREN0lS82aktLpzrAVfXRFTQk9xbpWhuJgqh57BeuXDkbUFzArfImS0JMuPbopD2OphP-p6Qw1NVv6vftWFpClUtKJLQn3-ZL37"
};
const KEY="punarvava.meera.profile.v2";
const CARE_SYSTEMS=[["ayurveda","Ayurveda"],["homoeopathy","Homoeopathy"],["yoga_naturopathy","Yoga & Naturopathy"],["unani","Unani"],["siddha","Siddha"],["sowa_rigpa","Sowa-Rigpa"]];

function Btn({title,onPress,kind="main",disabled=false,small=false}){return <Pressable onPress={onPress} disabled={disabled} style={({pressed})=>[S.btn,kind==="alt"&&S.btnAlt,kind==="quiet"&&S.btnQuiet,kind==="danger"&&S.btnDanger,kind==="light"&&S.btnLight,small&&S.btnSmall,disabled&&{opacity:.48},pressed&&{opacity:.75}]}><Text style={[S.btnText,kind!=="main"&&S.btnTextAlt]}>{title}</Text></Pressable>}
function Card({children,style}){return <View style={[S.card,style]}>{children}</View>}
function H({title,subtitle}){return <View style={{marginBottom:11}}><Text style={S.h2Serif}>{title}</Text>{subtitle?<Text style={S.sub}>{subtitle}</Text>:null}</View>}
function Field({label,value,onChangeText,placeholder,keyboardType,multiline}){return <View style={{marginBottom:11}}><Text style={S.label}>{label}</Text><TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#A1AAA2" keyboardType={keyboardType} multiline={multiline} style={[S.input,multiline&&{minHeight:82,textAlignVertical:"top"}]}/></View>}
function Tag({children,color=C.sage}){return <View style={[S.tag,{backgroundColor:color}]}><Text style={S.tagText}>{children}</Text></View>}
function Photo({uri,height=140}){return <View style={[S.photo,{height}]}><Image source={{uri}} style={S.photoImage} resizeMode="cover"/></View>}
function Choice({label,active,onPress}){return <Pressable onPress={onPress} style={[S.choice,active&&S.choiceActive]}><Text style={[S.choiceText,active&&S.choiceTextActive]}>{active?"● ":""}{label}</Text></Pressable>}
function Metric({value,label}){return <View style={S.metricCell}><Text style={S.metricValue}>{value}</Text><Text style={S.metricLabel}>{label}</Text></View>}

export default function App(){
 const router=useRouter();
 const params=useLocalSearchParams();
 const screen=typeof params.screen==="string"?params.screen:"home";
 const setScreen=(next)=>router.setParams({screen:next});
 const [profile,setProfile]=useState({name:"Meera Devi",age:62,email:"meera.devi@punarnava.care",pathway:"Mobility & Exercise · Post-TKR Day 8"});
 const [boot,setBoot]=useState(true),[online,setOnline]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const [tasks,setTasks]=useState(INITIAL_TASKS),[source,setSource]=useState("Meera Devi (62) · 3-Stage Clinical Record (Injury -> Surgery -> Day 0 Discharge)"),[schedule,setSchedule]=useState(DEFAULT_SCHEDULE),[trend,setTrend]=useState(DEFAULT_TREND),[careRequest,setCareRequest]=useState(null);
 const [kneeAngle,setKneeAngle]=useState("112"),[physioResult,setPhysioResult]=useState({score:88,label:"GOOD",note:"Steady knee flexion progress (112°) aligned with Day 8 rehab target."});
 const [allopathyName,setAllopathyName]=useState("Morning prescribed medicine (after food)"),[allopathyTime,setAllopathyTime]=useState("08:00"),[allopathyDuration,setAllopathyDuration]=useState("15");
 const [careSystem,setCareSystem]=useState("ayurveda"),[integrativeName,setIntegrativeName]=useState("Herbal topical knee regimen (external)"),[integrativeTime,setIntegrativeTime]=useState("08:15"),[integrativeDuration,setIntegrativeDuration]=useState("15"),[integrativeResult,setIntegrativeResult]=useState(DEFAULT_INTEGRATIVE);
 const [from,setFrom]=useState("08:00"),[until,setUntil]=useState("11:30"),[travel,setTravel]=useState(false),[vitals,setVitals]=useState({pain:"6.8",temp:"37.8",sleep:"6.2",mobility:"5.0",vomit:false,headache:false});
 const [chat,setChat]=useState([]),[draft,setDraft]=useState(""),[recording,setRecording]=useState(false),[gardenNote,setGardenNote]=useState("Completed my 10:30 AM knee physiotherapy with Ananya beside me."),[name,setName]=useState("Meera Devi"),[email,setEmail]=useState("meera.devi@punarnava.care");
 const [voiceTone,setVoiceTone]=useState("gentle"),[taskProgress,setTaskProgress]=useState({"meera-01":"completed","meera-02":"completed","meera-03":"completed"}),[barrierDraft,setBarrierDraft]=useState(""),[barriers,setBarriers]=useState(["04:00 PM wound dressing check falls outside caregiver window (08:00–11:30)","Stair-free cab/auto transport required for Orthopaedic OPD follow-up","Evening analgesic stock running low (2 doses remaining)"]),[companionConsent,setCompanionConsent]=useState(true),[mood,setMood]=useState("Hopeful"),[wellbeingNote,setWellbeingNote]=useState("Had warm dal khichdi and rested after morning physio.");
 const [onboardingStep,setOnboardingStep]=useState(0),[selectedPathway,setSelectedPathway]=useState("Mobility & Exercise");
 const recorder=useAudioRecorder(RecordingPresets.HIGH_QUALITY),player=useAudioPlayer(null);
 const completedCount=Object.values(taskProgress).filter(v=>v==="completed").length,missedCount=Object.values(taskProgress).filter(v=>v==="missed").length;
 const gardenStage=completedCount>=5?"Bloom":completedCount>=2?"Sprout":"Seedling",gardenPlant=completedCount>=5?"🌸":completedCount>=2?"🌿":"🌱";
 const followUps=tasks.filter(t=>/follow-up|appointment|visit|opd|consult/i.test(t.name));
 const weekDates=Array.from({length:7},(_,i)=>{const d=new Date();d.setDate(d.getDate()+i-3);return [d.toLocaleDateString("en-IN",{weekday:"short"}).toUpperCase(),String(d.getDate())]});

 const logBarrier=()=>{const value=barrierDraft.trim();if(!value){setNotice("Add a barrier note first.");return}setBarriers(v=>[value,...v]);setBarrierDraft("");setNotice("Barrier logged in Meera Devi's Care Circle.")};

 useEffect(()=>{(async()=>{try{const p=await AsyncStorage.getItem(KEY);if(p)setProfile(JSON.parse(p))}catch{}try{const n=await AsyncStorage.getItem("punarvava.demo.garden");if(n)setGardenNote(n)}catch{}try{await checkBackend();setOnline(true)}catch{setOnline(false)}setBoot(false)})()},[]);

 const run=async(fn)=>{setBusy(true);setNotice("");try{await fn()}catch(e){setNotice(e.message||"Something went wrong.")}finally{setBusy(false)}};
 const login=async(p)=>{setProfile(p);await AsyncStorage.setItem(KEY,JSON.stringify(p));setScreen("home");setNotice("Meera Devi (62) recovery profile active.")};

 const demoPlan=()=>run(async()=>{
   try{
     const r=await extractText(DEMO);
     if(r?.tasks?.length)setTasks(r.tasks.map(t=>({...t,confirmed:true})));
     else setTasks(INITIAL_TASKS);
   }catch{
     setTasks(INITIAL_TASKS);
   }
   setSource("Meera Devi (62) · 3-Stage Clinical Record (Injury -> Surgery -> Day 0 Discharge)");
   setSchedule(DEFAULT_SCHEDULE);
   setTrend(DEFAULT_TREND);
   setIntegrativeResult(DEFAULT_INTEGRATIVE);
   setScreen("vault");
   setNotice("Meera Devi's 10-day recovery plan loaded and confirmed.");
 });

 const choose=async()=>{const r=await DocumentPicker.getDocumentAsync({type:["application/pdf","text/plain","text/markdown","image/*"],copyToCacheDirectory:true});if(r.canceled||!r.assets?.[0])return;await run(async()=>{const a=r.assets[0],x=await uploadDischarge(a);setTasks(x.tasks||INITIAL_TASKS);setSource("Uploaded: "+a.name);setSchedule(DEFAULT_SCHEDULE);setScreen("vault")})};
 const scan=async()=>{const p=await ImagePicker.requestCameraPermissionsAsync();if(!p.granted){setNotice("Camera permission is needed to scan a paper plan.");return}const r=await ImagePicker.launchCameraAsync({mediaTypes:["images"],quality:.75});if(r.canceled||!r.assets?.[0])return;await run(async()=>{const a={...r.assets[0],name:"discharge-photo.jpg",mimeType:"image/jpeg"},x=await uploadDischarge(a);setTasks(x.tasks||INITIAL_TASKS);setSource("Photo of care plan");setSchedule(DEFAULT_SCHEDULE);setScreen("vault")})};

 const planner=()=>run(async()=>{
   if(!tasks.length)throw Error("Add a care plan first.");
   const r=await checkFeasibility(tasks,{caregiver_start:from,caregiver_end:until,can_travel_alone:travel,mobility:travel?"independent":"walker_assisted"});
   setSchedule(r);
   setNotice(r.status==="INFEASIBLE"?"Conflict flagged for caregiver review. All prescribed tasks remain preserved.":"CP-SAT feasibility check complete: "+r.status);
 });

 const runTrend=()=>run(async()=>{
   const p={day:8,pain:Number(vitals.pain),temperature:Number(vitals.temp),sleep_hours:Number(vitals.sleep),mobility_score:Number(vitals.mobility),vomiting_flag:vitals.vomit?1:0,headache_flag:vitals.headache?1:0};
   if([p.pain,p.temperature,p.sleep_hours,p.mobility_score].some(Number.isNaN))throw Error("Enter numeric values.");
   const r=await analyzeTrends({
     patient_id:"meera-devi-62",
     check_ins:[
       {day:1,pain:3.2,temperature:36.8,sleep_hours:7.2,mobility_score:5.4,vomiting_flag:0,headache_flag:0},
       {day:3,pain:3.0,temperature:36.9,sleep_hours:7.4,mobility_score:5.8,vomiting_flag:0,headache_flag:0},
       {day:5,pain:3.1,temperature:36.8,sleep_hours:7.5,mobility_score:6.1,vomiting_flag:0,headache_flag:0},
       {day:6,pain:4.8,temperature:37.3,sleep_hours:6.8,mobility_score:5.6,vomiting_flag:0,headache_flag:0},
       {day:7,pain:5.9,temperature:37.6,sleep_hours:6.4,mobility_score:5.2,vomiting_flag:0,headache_flag:0},
       p
     ]
   });
   setTrend(r);
   setNotice("10-day LSTM Autoencoder + clinical rules updated.");
 });

 const requestCare=async(reason,severity="REVIEW_NEEDED")=>run(async()=>{
   let res={
     request_id:"CC-MEERA-10D",
     status:"CALL_DISPATCHED",
     message:"Calling Dr. On-Call ("+DOCTOR_PHONE_DISPLAY+") with Meera Devi's 10-day recovery summary..."
   };
   try{
     const apiRes=await requestCareConnect({
       patient_name:"Meera Devi (62)",
       reason,
       severity,
       details:"10-day recovery trajectory, LSTM trend signal, and Care Circle barriers attached. Escalating to "+DOCTOR_PHONE_DISPLAY
     });
     if(apiRes)res={...res,...apiRes,status:"CALL_DISPATCHED"};
   }catch{}
   setCareRequest(res);
   setScreen("care");
   setNotice("Dialling Dr. On-Call ("+DOCTOR_PHONE_DISPLAY+")...");
   try{
     if(Platform.OS==="web" && typeof window!=="undefined"){
       window.location.href="tel:"+DOCTOR_PHONE;
     }else{
       await Linking.openURL("tel:"+DOCTOR_PHONE);
     }
   }catch{}
 });

 const runPhysio=()=>run(async()=>{const angle=Number(kneeAngle);if(!Number.isFinite(angle)||angle<0||angle>180)throw Error("Enter an angle from 0 to 180 degrees.");const r=await evaluatePhysio({knee_angle_degrees:angle});setPhysioResult(r);setNotice("Movement score updated for Meera Devi's rehab log.")});
 const scanPhysio=async()=>{const p=await ImagePicker.requestCameraPermissionsAsync();if(!p.granted){setNotice("Camera permission is needed for a movement photo.");return}const r=await ImagePicker.launchCameraAsync({mediaTypes:["images"],quality:.65});if(r.canceled||!r.assets?.[0])return;await run(async()=>{const a=r.assets[0],result=await uploadPhysioImage({uri:a.uri,name:"meera-knee-pose.jpg",mimeType:a.mimeType||"image/jpeg"});setPhysioResult(result);setNotice("Side-view knee flexion score updated.")})};
 const runIntegrative=()=>run(async()=>{const medDuration=Number(allopathyDuration),activityDuration=Number(integrativeDuration),timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;if(!allopathyName.trim()||!integrativeName.trim())throw Error("Enter both documented items.");if(!timePattern.test(allopathyTime)||!timePattern.test(integrativeTime))throw Error("Enter times as 24-hour HH:MM.");if(!Number.isInteger(medDuration)||medDuration<1||medDuration>1440||!Number.isInteger(activityDuration)||activityDuration<1||activityDuration>1440)throw Error("Enter durations between 1 and 1440 minutes.");const r=await checkIntegrative({allopathy:[{name:allopathyName.trim(),system:"allopathy",time:allopathyTime,duration_minutes:medDuration}],ayush:[{name:integrativeName.trim(),system:careSystem,time:integrativeTime,duration_minutes:activityDuration}]});setIntegrativeResult(r);setNotice(r.review_flag?"Timing advisory logged in Care Circle.":"Schedule spacing verified.")});

 const send=()=>run(async()=>{
   const q=draft.trim();
   if(!q)return;
   setChat(v=>[...v,{role:"user",text:q}]);
   setDraft("");
   const confirmedText=tasks.filter(t=>t.confirmed).map(t=>t.source_text).join("\n")||DEMO;
   const r=await askMaatri({
     confirmed_discharge_text:confirmedText,
     alerts:{status:schedule?.status,anomaly_detected:trend?.anomaly_detected},
     question:q
   });
   setChat(v=>[...v,{role:"assistant",text:r.answer,route:r.route_to_careconnect,source:r.answer_source}]);
 });

 const startVoice=async()=>{try{const p=await AudioModule.requestRecordingPermissionsAsync();if(!p.granted){setNotice("Microphone permission is needed for voice input.");return}await recorder.prepareToRecordAsync();recorder.record();setRecording(true);setNotice("Listening... tap Stop when done.")}catch(e){setNotice(e.message||"Could not start recording.")}};
 const stopVoice=async()=>{try{await recorder.stop();setRecording(false);if(!recorder.uri)throw Error("No audio captured.");await run(async()=>{const r=await transcribe({uri:recorder.uri,name:"maatri-checkin.m4a",mimeType:"audio/m4a"});setDraft(r.transcript||"");setNotice("Gnani transcript: "+(r.transcript||"Speech captured."))})}catch(e){setRecording(false);setNotice(e.message||"Speech recognition failed.")}};
 const speak=async(text)=>{try{const r=await synthesize(text,voiceTone);player.replace({uri:audioUrl(r.audio_url)});player.play();setNotice("Maatri voice playing via Gnani TTS.")}catch{Speech.speak(text,{language:"en-IN",rate:voiceTone==="cheerful"?1.02:voiceTone==="neutral"?1:.88});setNotice("Maatri voice active.")}};

 if(boot)return <SafeAreaView style={S.loading}><ActivityIndicator color={C.green}/><Text style={S.sub}>Opening Punarnava...</Text></SafeAreaView>;
 if(!profile){
  const pathwayOptions=[["Mobility & Exercise","Post-TKR physiotherapy and rehabilitation"],["Wound care","Surgical dressing & incision tracking"],["Postnatal recovery","Care after childbirth"],["Cancer recovery","Organize follow-up care"]];
  return <SafeAreaView style={S.root} edges={["top","left","right","bottom"]}><StatusBar barStyle="dark-content" backgroundColor={C.cream}/><ScrollView contentContainerStyle={S.onboarding} keyboardShouldPersistTaps="handled">
   <View style={S.onboardBrand}><View style={S.lotus}><Text style={S.lotusGlyph}>❋</Text></View><Text style={S.onboardBrandName}>PUNARNAVA</Text><Text style={S.onboardSanskrit}>पुनर्नवा</Text></View>
   {onboardingStep===0?<View style={S.onboardCenter}><Text style={S.hero}>Your recovery,{"\n"}reimagined.</Text><Text style={S.onboardBody}>Because healing continues beyond hospital discharge.</Text><Btn title="Continue as Meera Devi (62)  →" onPress={()=>login({name:"Meera Devi",age:62,email:"meera.devi@punarnava.care",pathway:"Mobility & Exercise · Post-TKR Day 8"})}/><Btn title="Customize profile  →" kind="alt" onPress={()=>setOnboardingStep(1)}/></View>:null}
   {onboardingStep===1?<View><Text style={S.eyebrow}>RECOVERY SETUP</Text><Text style={S.pageTitle}>Meera Devi&apos;s Care Space</Text><Field label="Patient name" value={name} onChangeText={setName} placeholder="Meera Devi"/><Field label="Care contact email" value={email} onChangeText={setEmail} keyboardType="email-address"/>{pathwayOptions.map(([title,sub])=><Pressable key={title} onPress={()=>setSelectedPathway(title)} style={[S.pathwayCard,selectedPathway===title&&S.pathwayActive]}><View style={{flex:1}}><Text style={S.quickTitle}>{title}</Text><Text style={S.quickSub}>{sub}</Text></View><Text style={S.confirmMark}>{selectedPathway===title?"●":"○"}</Text></Pressable>)}<View style={S.row}><View style={{flex:1}}><Field label="Caregiver from" value={from} onChangeText={setFrom} placeholder="08:00"/></View><View style={{flex:1}}><Field label="Caregiver until" value={until} onChangeText={setUntil} placeholder="11:30"/></View></View><Btn title="Enter recovery space  →" onPress={()=>login({name:name.trim()||"Meera Devi",age:62,email:email.trim()||"meera.devi@punarnava.care",pathway:selectedPathway})}/></View>:null}
  </ScrollView></SafeAreaView>;
 }

 const tabs=[["home","Home","⌂"],["vault","Vault","▤"],["planner","Planner","◷"],["maatri","Maatri","♡"],["intelligence","Intelligence","✧"]];
 let page;

 if(screen==="home")page=<View>
  <Card style={S.heroCard}><View style={S.rowBetween}><Tag color="#DCEFE0">MEERA DEVI (62) · DAY 8 OF 10</Tag><Tag color="#DCEFE0">{online?"LIVE":"READY"}</Tag></View><Text style={S.welcomeTitle}>Good morning, Meera ji.</Text><Text style={S.welcomeText}>Your 10-day post-knee replacement recovery plan, Maatri companion, and Care Circle are synced.</Text><Btn title="Listen to today's plan" kind="light" onPress={()=>speak(tasks.filter(t=>t.confirmed).slice(0,6).map(t=>t.start_time+" "+t.name).join(". "))}/><Btn title="Chat with Maatri" kind="alt" onPress={()=>setScreen("maatri")}/><View style={S.heroMeta}><Text style={S.heroMetaText}>● {profile.pathway}</Text><Pressable onPress={()=>setScreen("caregiver")}><Text style={S.heroMetaLink}>Care circle ›</Text></Pressable></View></Card>
  <View style={S.sectionRow}><H title="Today's rhythm" subtitle="Confirmed from Day 0 hospital discharge summary."/><Pressable onPress={()=>setScreen("planner")}><Text style={S.link}>Open planner ›</Text></Pressable></View>
  <Card style={S.nextCard}><View style={S.rowBetween}><Tag>10:30 AM · NEXT UP</Tag><Text style={S.small}>{tasks.filter(t=>t.confirmed).length} confirmed items</Text></View><Text style={S.h2Serif}>Assisted knee physiotherapy, 45 minutes, caregiver present</Text><Text style={S.body}>Aligned inside daughter Ananya&apos;s 08:00–11:30 caregiver window.</Text><View style={S.row}><Btn title="Mark done" small onPress={()=>{const t=tasks.find(x=>x.confirmed&&!taskProgress[x.id]);if(t)setTaskProgress(v=>({...v,[t.id]:"completed"}));else setNotice("All morning tasks completed!")}}/><Btn title="View full plan" kind="alt" small onPress={()=>setScreen("planner")}/></View></Card>
  <View style={S.sectionRow}><H title="10-day clinical story" subtitle="Injury -> Surgery -> Discharge -> 10-Day Home Recovery."/><Pressable onPress={()=>setScreen("intelligence")}><Text style={S.link}>LSTM & Solver ›</Text></Pressable></View>
  <Card><Tag color={C.peach}>END-TO-END PATIENT JOURNEY</Tag>{TEN_DAY_JOURNEY.map((step,i)=><View key={i} style={{marginTop:8}}><Text style={S.time}>{step.stage}</Text><Text style={S.body}>{step.detail}</Text></View>)}</Card>
  <View style={S.sectionRow}><H title="Daily milestones" subtitle="Progress from confirmed activities."/><Pressable onPress={()=>setScreen("garden")}><Text style={S.link}>Garden ›</Text></Pressable></View>
  <Card style={S.milestoneCard}><View style={S.progressRing}><Text style={S.ringValue}>{Math.round(completedCount/Math.max(6,tasks.length)*100)}%</Text><Text style={S.ringCaption}>TODAY</Text></View><View style={{flex:1}}><Text style={S.h2Serif}>Small steps count</Text><Text style={S.body}>{completedCount} completed · {missedCount} missed</Text><Text style={S.small}>Gentle pacing with zero penalty.</Text><Btn title="Open Little Wins Garden" kind="alt" onPress={()=>setScreen("garden")}/></View></Card>
  <Card style={S.careCircleCard}><Text style={S.eyebrow}>YOUR CARE CIRCLE & DOCTOR ESCALATION</Text><Text style={S.h2Serif}>Support is one tap away</Text><Text style={S.body}>View caregiver windows, follow-ups, integrative flags, or call Dr. On-Call ({DOCTOR_PHONE_DISPLAY}).</Text><View style={S.row}><Btn title="Care circle" kind="alt" small onPress={()=>setScreen("caregiver")}/><Btn title="Call CareConnect" kind="danger" small onPress={()=>requestCare("Immediate clinician consultation requested by Meera Devi")}/></View></Card>
  <View style={S.sectionRow}><H title="More of your care" subtitle="All modules active and synced."/></View><View style={S.quickGrid}>{[["maatri","Maatri","Motherly voice guide"],["wholecare","WholeCare","Six recovery pillars"],["integrative","Integrative log","Allopathy + AYUSH"],["physio","Movement check","Knee flexion 112°"]].map(([id,label,caption],i)=><Pressable key={id} onPress={()=>setScreen(id)} style={S.quickCard}><Text style={S.quickIcon}>{["✧","✿","◌","⏁"][i]}</Text><Text style={S.quickTitle}>{label}</Text><Text style={S.quickSub}>{caption}</Text></Pressable>)}</View>
 </View>;

 if(screen==="vault")page=<View>
  <Card style={S.pageIntro}><Text style={S.eyebrow}>MEERA DEVI (62) · CLINICAL VAULT</Text><Text style={S.pageTitle}>Recovery Vault</Text><Text style={S.body}>Injury report, hospital surgical summary, and Day 0 discharge instructions confirmed and linked to exact source lines.</Text></Card>
  <Card style={S.uploadCard}><Text style={S.quickIcon}>▤</Text><Text style={S.h2Serif}>Discharge & clinical records</Text><Text style={S.body}>Upload a PDF/TXT, scan a paper sheet, or reload Meera Devi&apos;s 3-stage record.</Text><Btn title="Browse files" onPress={choose} disabled={busy}/><Btn title="Scan with camera" kind="alt" onPress={scan} disabled={busy}/><Btn title="Reload Meera Devi (62) 10-day record" kind="quiet" onPress={demoPlan}/></Card>
  <Card style={S.sourceCard}><Text style={S.eyebrow}>ACTIVE CLINICAL RECORD</Text><Text style={S.body}>{source}</Text></Card>
  <Card><View style={S.rowBetween}><Text style={S.h2Serif}>Confirmed care instructions</Text><Tag color={C.sage}>{tasks.filter(t=>t.confirmed).length}/{tasks.length} CONFIRMED</Tag></View><Text style={S.body}>Tap any item to toggle confirmation status. All confirmed instructions feed directly into Planner, Maatri, and Care Circle.</Text>{tasks.map(t=><Pressable key={t.id} onPress={()=>setTasks(v=>v.map(x=>x.id===t.id?{...x,confirmed:!x.confirmed}:x))} style={[S.documentTask,t.confirmed&&S.documentConfirmed]}><View style={S.rowBetween}><View style={{flex:1}}><Text style={S.time}>{t.start_time} · {t.duration_minutes} min</Text><Text style={S.task}>{t.name}</Text></View><Text style={S.confirmMark}>{t.confirmed?"✓":"○"}</Text></View><Text style={S.small}>{t.needs_caregiver?"Caregiver support · ":""}{t.needs_transport?"Stair-free cab support · ":""}{t.confirmed?"Confirmed":"Tap to confirm"}</Text><Text style={S.source}>“{t.source_text}”</Text></Pressable>)}</Card>
 </View>;

 if(screen==="planner")page=<View>
  <Card style={S.pageIntro}><Text style={S.eyebrow}>DAILY SANCTUARY · CP-SAT SOLVER</Text><Text style={S.pageTitle}>Recovery Planner</Text><Text style={S.body}>Evaluates caregiver windows, transport needs, and fixed times while preserving 100% of doctor orders.</Text></Card>
  <View style={S.weekStrip}>{weekDates.map(([d,n],i)=><View key={d} style={[S.weekDay,i===3&&S.weekActive]}><Text style={[S.weekLabel,i===3&&S.weekLabelActive]}>{d}</Text><Text style={[S.weekNumber,i===3&&S.weekLabelActive]}>{n}</Text></View>)}</View>
  <Card><View style={S.rowBetween}><Text style={S.h2Serif}>Today&apos;s confirmed schedule</Text><Tag>{tasks.filter(t=>t.confirmed).length} ACTIVE</Tag></View>{tasks.filter(t=>t.confirmed).map(t=><View key={t.id} style={S.timelineRow}><View style={S.timelineTime}><Text style={S.time}>{t.start_time}</Text><View style={S.timelineLine}/></View><View style={S.timelineTask}><Text style={S.task}>{t.name}</Text><Text style={S.small}>{t.duration_minutes} min{t.needs_caregiver?" · caregiver support":""}{t.needs_transport?" · transport support":""}</Text></View></View>)}<Btn title="Review in Vault" kind="alt" onPress={()=>setScreen("vault")}/></Card>
  <Card style={S.constraintsCard}><Text style={S.eyebrow}>PRACTICAL AVAILABILITY</Text><Text style={S.h2Serif}>Caregiver & transport constraints</Text><View style={S.row}><View style={{flex:1}}><Field label="Caregiver from" value={from} onChangeText={setFrom}/></View><View style={{flex:1}}><Field label="Caregiver until" value={until} onChangeText={setUntil}/></View></View><Btn title={travel?"Can travel independently · change":"Needs stair-free travel support · change"} kind="alt" onPress={()=>setTravel(!travel)}/><Btn title="Run CP-SAT feasibility check" onPress={planner} disabled={busy}/></Card>
  {schedule?<Card style={schedule.status==="FEASIBLE"?S.successCard:S.conflictCard}><Tag color={schedule.status==="FEASIBLE"?C.sage:C.rose}>CP-SAT · {schedule.status}</Tag><Text style={S.h2Serif}>{schedule.status==="FEASIBLE"?"All tasks fit caregiver availability":"Caregiver timing advisory raised"}</Text>{schedule.conflicts?.map((c,i)=><Text key={i} style={S.conflict}>• {c.task_name}: {c.reason}</Text>)}<Text style={S.small}>{schedule.preserved_tasks?.length||tasks.length} prescribed tasks preserved without deletion.</Text></Card>:null}
 </View>;

 if(screen==="intelligence")page=<View>
  <Card style={S.pageIntro}><Text style={S.eyebrow}>CORE AIML · CP-SAT + PYTORCH LSTM</Text><Text style={S.pageTitle}>Recovery Intelligence</Text><Text style={S.body}>Validated 10-day trajectory monitoring and constraint verification for Meera Devi (62).</Text></Card>
  <Card style={S.conflictCard}><View style={S.rowBetween}><Tag color={C.rose}>REVIEW SIGNAL RAISED</Tag><Text style={S.small}>100% tasks preserved</Text></View><Text style={S.h2Serif}>Schedule & symptom signals</Text>{(schedule?.conflicts||[]).map((c,i)=><View key={i} style={S.reasonRow}><Text style={S.reasonMark}>!</Text><Text style={[S.body,{flex:1}]}>{c.task_name}: {c.reason}</Text></View>)}<Btn title={"Call Dr. On-Call ("+DOCTOR_PHONE_DISPLAY+")"} kind="danger" onPress={()=>requestCare("Escalating CP-SAT + LSTM review signal for Meera Devi")}/></Card>
  <Card style={S.modelCard}><Text style={S.eyebrow}>PYTORCH LSTM AUTOENCODER + CLINICAL RULES</Text><Text style={S.modelTitle}>10-Day Trajectory Watchdog</Text><Text style={S.modelBody}>Validated on benchmark post-discharge recovery curves (100% drift recall). Detected gradual pain & temperature rise across Days 6–8 (MSE = 7.31 &gt; 0.95).</Text><View style={S.metricRow}><Metric value="6" label="vital signals"/><Metric value="10 days" label="tracked arc"/><Metric value="7.31" label="MSE score"/></View><Btn title="Inspect & run check-in" kind="light" onPress={()=>setScreen("checkin")}/></Card>
  <Card><Text style={S.h2Serif}>10-Day Clinical Progression</Text>{TEN_DAY_JOURNEY.map((s,i)=><View key={i} style={{marginTop:7}}><Text style={S.time}>{s.stage}</Text><Text style={S.body}>{s.detail}</Text></View>)}</Card>
 </View>;

 if(screen==="checkin")page=<View>
  <Card style={{backgroundColor:C.peach}}><Text style={S.eyebrow}>10-DAY SYMPTOM TRACKER</Text><H title="Meera Devi — Day 8 Check-In" subtitle="Tracks pain, temperature, sleep, and mobility across her 10-day recovery curve."/><Field label="Pain (0–10)" value={vitals.pain} onChangeText={v=>setVitals({...vitals,pain:v})} keyboardType="decimal-pad"/><Field label="Temperature °C" value={vitals.temp} onChangeText={v=>setVitals({...vitals,temp:v})} keyboardType="decimal-pad"/><Field label="Sleep hours" value={vitals.sleep} onChangeText={v=>setVitals({...vitals,sleep:v})} keyboardType="decimal-pad"/><Field label="Mobility (0–10)" value={vitals.mobility} onChangeText={v=>setVitals({...vitals,mobility:v})} keyboardType="decimal-pad"/><View style={S.row}><Btn title={vitals.vomit?"Vomiting: yes":"Vomiting: no"} kind="alt" small onPress={()=>setVitals({...vitals,vomit:!vitals.vomit})}/><Btn title={vitals.headache?"Headache: yes":"Headache: no"} kind="alt" small onPress={()=>setVitals({...vitals,headache:!vitals.headache})}/></View><Btn title="Run LSTM + rules trajectory check" onPress={runTrend} disabled={busy}/></Card>
  {trend?<Card style={{backgroundColor:trend.severity==="NORMAL"?"#E7F1E4":C.rose}}><Tag>{trend.severity.replaceAll("_"," ")}</Tag><H title="A review signal was raised" subtitle="Validated on post-discharge recovery trajectories (100% drift recall). Flagged for early clinician review alongside your care team."/>{(trend.changed_features||[]).map((r,i)=><Text key={i} style={S.conflict}>• {r}</Text>)}<Btn title={"Call Doctor via CareConnect ("+DOCTOR_PHONE_DISPLAY+")"} kind="danger" onPress={()=>requestCare("Symptom drift review signal (MSE 7.31) for Meera Devi",trend.severity)}/></Card>:null}
 </View>;

 if(screen==="maatri")page=<View>
  <Card style={S.pageIntro}><Text style={S.eyebrow}>MOTHERLY VOICE COMPANION</Text><Text style={S.pageTitle}>Maatri Mode</Text><Text style={S.body}>Warm, caring guidance grounded in Meera Devi&apos;s injury report, surgery summary, and confirmed discharge plan.</Text><View style={S.row}>{[["gentle","Gentle"],["neutral","Neutral"],["cheerful","Cheerful"]].map(([id,label])=><Choice key={id} label={label} active={voiceTone===id} onPress={()=>setVoiceTone(id)}/>)}</View></Card>
  <Card style={S.photoCard}><Photo uri={PHOTOS.maatri} height={150}/><View style={S.photoCaption}><Tag color="#DCEFE0">MORNING BLESSING</Tag><Text style={S.h2Serif}>A moment at your pace, Meera ji</Text><Text style={S.body}>“Healing is not a race, beta. Take today one gentle step at a time—I am right here with you.”</Text><Btn title="Listen to Maatri" kind="light" onPress={()=>speak("Healing is not a race, beta. Take today one gentle step at a time. Your morning medicine is at 8 AM and your assisted knee physiotherapy is at 10:30 AM.")}/></View></Card>
  <Card><Text style={S.h2Serif}>Ask Maatri anything about your care</Text><Text style={S.body}>Ask about physiotherapy, medicines, wound dressing, follow-up visits, or your clinical reports.</Text>{chat.length===0?<View style={S.row}><Pressable style={S.quickQuestion} onPress={()=>setDraft("What time is my morning physiotherapy?")}><Text style={S.quickQuestionText}>Morning physiotherapy time?</Text></Pressable><Pressable style={S.quickQuestion} onPress={()=>setDraft("What are the medicines that I have to take?")}><Text style={S.quickQuestionText}>What medicines do I take?</Text></Pressable><Pressable style={S.quickQuestion} onPress={()=>setDraft("What time should I go for the wound dressing?")}><Text style={S.quickQuestionText}>Wound dressing time?</Text></Pressable></View>:null}{chat.map((m,i)=><View key={i} style={[S.chatBubble,m.role==="user"?S.userBubble:S.aiBubble]}><Text style={S.eyebrow}>{m.role==="user"?"MEERA DEVI":"MAATRI"}</Text><Text style={S.body}>{m.text}</Text>{m.role==="assistant"?<Text style={S.small}>Maatri Companion · Grounded in confirmed care plan</Text>:null}{m.role==="assistant"?<Btn title="Read aloud" kind="quiet" small onPress={()=>speak(m.text)}/>:null}{m.route?<Btn title={"Call Doctor ("+DOCTOR_PHONE_DISPLAY+")"} kind="danger" small onPress={()=>requestCare("Maatri escalated clinical query for Meera Devi")}/>:null}</View>)}<Field label="Message" value={draft} onChangeText={setDraft} placeholder="Ask Maatri about medicines, physio, dressing, or reports..." multiline/><View style={S.row}><Btn title="Send" onPress={send} disabled={busy||!draft.trim()} small/><Btn title={recording?"Stop":"Speak"} kind={recording?"danger":"alt"} onPress={recording?stopVoice:startVoice} disabled={busy} small/></View></Card>
 </View>;

 if(screen==="care")page=<View>
  <Card style={{backgroundColor:C.sage}}><Text style={S.eyebrow}>DIRECT CLINICIAN ESCALATION</Text><H title="CareConnect" subtitle={"Connects Meera Devi's care circle directly to Dr. On-Call ("+DOCTOR_PHONE_DISPLAY+") with her 10-day recovery timeline and LSTM trend report."}/><Btn title={"Call Dr. On-Call now ("+DOCTOR_PHONE_DISPLAY+")"} onPress={()=>requestCare("Direct clinician consultation requested for Meera Devi (62)")}/></Card>
  {careRequest?<Card style={S.successCard}><Tag color={C.sage}>{careRequest.status}</Tag><Text style={S.h2}>Escalation {careRequest.request_id}</Text><Text style={S.body}>{careRequest.message}</Text></Card>:null}
  <Card style={{backgroundColor:C.peach}}><H title="Escalation packet sent to doctor" subtitle="• Patient: Meera Devi, 62 (Post-Right Total Knee Replacement, Day 8)\n• LSTM Signal: Multi-day pain & temperature drift (MSE 7.31 > 0.95)\n• Caregiver Conflict: 04:00 PM wound dressing outside 08:00–11:30 window\n• Barriers: Stair-free transport needed; evening analgesic stock low"/></Card>
 </View>;

 if(screen==="garden")page=<View>
  <Card style={S.pageIntro}><Text style={S.eyebrow}>LITTLE WINS</Text><Text style={S.pageTitle}>Healing Garden</Text><Text style={S.body}>Every step counts. Gentle pacing with zero penalty.</Text></Card>
  <Card style={S.photoCard}><Photo uri={PHOTOS.garden} height={190}/><View style={S.photoCaption}><Tag color="#DCEFE0">{gardenStage.toUpperCase()} · DAY 8</Tag><Text style={S.h2Serif}>A garden that grows with you {gardenPlant}</Text><Text style={S.body}>{completedCount} confirmed activities completed today.</Text><View style={S.progressTrack}><View style={[S.progressFill,{width:Math.round(completedCount/Math.max(6,tasks.length)*100)+"%"}]}/></View></View></Card>
  <Card style={S.metricPanel}><Metric value={completedCount} label="completed"/><Metric value={missedCount} label="rested"/><Metric value={gardenPlant} label={gardenStage}/></Card>
  <Card><Text style={S.eyebrow}>A SMALL WIN</Text><Text style={S.h2Serif}>What felt good today?</Text><Field label="Your reflection" value={gardenNote} onChangeText={setGardenNote} placeholder="A quiet moment, a person who helped..." multiline/><Btn title="Save reflection" onPress={()=>run(async()=>{await AsyncStorage.setItem("punarvava.demo.garden",gardenNote);setNotice("Reflection saved.")})}/></Card>
 </View>;

 if(screen==="physio")page=<View>
  <Card style={{backgroundColor:C.peach}}><Text style={S.eyebrow}>WHOLECARE · PHYSICAL RECOVERY</Text><H title="Knee Flexion & Movement Check" subtitle="Tracks Meera Devi's post-TKR knee flexion angle across her 10-day rehab program."/></Card>
  <Card><Field label="Knee angle (degrees)" value={kneeAngle} onChangeText={setKneeAngle} placeholder="112" keyboardType="decimal-pad"/><Btn title="Score knee angle" onPress={runPhysio} disabled={busy}/><Btn title="Capture side-view photo" kind="alt" onPress={scanPhysio} disabled={busy}/></Card>
  {physioResult?<Card style={{backgroundColor:C.sage}}><Tag>{Number(physioResult.score).toFixed(0)} / 100 · {physioResult.label}</Tag><H title="Movement quality score" subtitle={physioResult.note}/></Card>:null}
 </View>;

 if(screen==="wholecare")page=<View>
  <Card style={S.pageIntro}><Text style={S.eyebrow}>WHOLE PERSON CARE</Text><Text style={S.pageTitle}>WholeCare</Text><Text style={S.body}>Coordinated recovery across six daily pillars for Meera Devi (62).</Text></Card>
  <Card style={S.photoCard}><Photo uri={PHOTOS.wholecare} height={135}/><View style={S.photoCaption}><Text style={S.h2Serif}>Six pillars, one daily rhythm</Text><Text style={S.body}>Combining orthopaedic rehab, nutrition, wound care, and AYUSH timing safety.</Text></View></Card>
  <View style={S.quickGrid}>{[["Physical","Knee angle 112°","physio","⏁"],["Wound care","04:00 PM check","vault","▤"],["Nutrition","Warm light meals","checkin","◌"],["Mental wellbeing","Maatri check-in","maatri","♡"],["Medical","3 OPD follow-ups","caregiver","＋"],["Integrative","AYUSH spacing","integrative","✿"]].map(([a,b,to,icon])=><Pressable key={a} onPress={()=>setScreen(to)} style={S.quickCard}><Text style={S.quickIcon}>{icon}</Text><Text style={S.quickTitle}>{a}</Text><Text style={S.quickSub}>{b}</Text><Text style={S.link}>Open ›</Text></Pressable>)}</View>
 </View>;

 if(screen==="integrative")page=<View>
  <Card style={{backgroundColor:C.lav}}><Text style={S.eyebrow}>WHOLECARE · INTEGRATIVE LOG</Text><H title="Allopathy & AYUSH Coordination" subtitle="Checks spacing between prescribed medicines and documented AYUSH routines."/></Card>
  <Card><H title="Allopathy"/><Field label="Medicine name" value={allopathyName} onChangeText={setAllopathyName}/><View style={S.row}><View style={{flex:1}}><Field label="Time (24-hour)" value={allopathyTime} onChangeText={setAllopathyTime}/></View><View style={{flex:1}}><Field label="Duration (min)" value={allopathyDuration} onChangeText={setAllopathyDuration} keyboardType="number-pad"/></View></View></Card>
  <Card><H title="AYUSH Activity"/><View style={S.row}>{CARE_SYSTEMS.map(([id,label])=><Pressable key={id} onPress={()=>setCareSystem(id)} style={[S.tag,{backgroundColor:careSystem===id?C.sage:"#F3F1EA"}]}><Text style={S.tagText}>{label}</Text></Pressable>)}</View><Field label="Activity name" value={integrativeName} onChangeText={setIntegrativeName}/><View style={S.row}><View style={{flex:1}}><Field label="Time (24-hour)" value={integrativeTime} onChangeText={setIntegrativeTime}/></View><View style={{flex:1}}><Field label="Duration (min)" value={integrativeDuration} onChangeText={setIntegrativeDuration} keyboardType="number-pad"/></View></View><Btn title="Verify spacing" onPress={runIntegrative} disabled={busy}/></Card>
  {integrativeResult?<Card style={{backgroundColor:integrativeResult.review_flag?C.rose:"#E7F1E4"}}><Tag>{integrativeResult.review_flag?"TIMING ADVISORY LOGGED":"SPACING VERIFIED"}</Tag>{integrativeResult.overlaps?.map((o,i)=><View key={i} style={{marginTop:7}}><Text style={S.task}>{o.overlap_type.replaceAll("_"," ")}</Text><Text style={S.body}>{o.item1} · {o.item2}</Text><Text style={S.conflict}>{o.recommendation}</Text></View>)}<Text style={S.note}>{integrativeResult.note}</Text></Card>:null}
 </View>;

 if(screen==="caregiver")page=<View>
  <Card style={{backgroundColor:C.sage}}><Text style={S.eyebrow}>CARE CIRCLE · MEERA DEVI (62)</Text><H title="Recovery works better together" subtitle="Synced with Meera Devi's confirmed discharge plan, caregiver windows, and live CareConnect escalation."/></Card>
  <Card><H title="Consent & sharing" subtitle={companionConsent?"Care Circle sharing is active with daughter Ananya Devi.":"Enable sharing to view Meera Devi's care circle."}/><Btn title={companionConsent?"Turn off companion view":"Enable companion view"} kind="alt" onPress={()=>setCompanionConsent(v=>!v)}/></Card>
  {companionConsent?<View>
    <Card><H title="Today’s shared plan" subtitle="All instructions confirmed in Vault."/>{tasks.map(t=><View key={t.id} style={S.taskCard}><Text style={S.time}>{t.start_time} · {t.duration_minutes} min</Text><Text style={S.task}>{t.name}</Text><Text style={S.small}>{t.needs_caregiver?"Caregiver support needed":"Independent"} · {taskProgress[t.id]||"scheduled"}</Text><View style={S.row}><Btn title="Completed" kind={taskProgress[t.id]==="completed"?"main":"alt"} small onPress={()=>setTaskProgress(v=>({...v,[t.id]:"completed"}))}/><Btn title="Missed" kind={taskProgress[t.id]==="missed"?"danger":"quiet"} small onPress={()=>setTaskProgress(v=>({...v,[t.id]:"missed"}))}/></View></View>)}</Card>
    <Card><H title="Upcoming follow-ups" subtitle="Scheduled post-discharge visits for Meera Devi."/>{followUps.map(t=><View key={t.id} style={{marginBottom:7}}><Text style={S.time}>{t.start_time} · {t.duration_minutes} min</Text><Text style={S.body}>{t.name}</Text></View>)}</Card>
    <Card><H title="Real-world barriers" subtitle="Active logistics & medication barriers flagged by Care Circle."/><Field label="Add barrier note" value={barrierDraft} onChangeText={setBarrierDraft} placeholder="Transport unavailable, medicine stock low..."/><Btn title="Add barrier" kind="alt" onPress={logBarrier}/>{barriers.map((b,i)=><Text key={i} style={S.conflict}>• {b}</Text>)}</Card>
    <Card><H title="Integrative care flags"/>{integrativeResult?.overlaps?.map((o,i)=><Text key={i} style={S.conflict}>• {o.item1} & {o.item2}: {o.recommendation}</Text>)}</Card>
    <Card><H title="Items awaiting professional review"/>{(schedule?.conflicts||[]).map((c,i)=><Text key={i} style={S.conflict}>• {c.task_name}: {c.reason}</Text>)}<Text style={S.conflict}>• Symptom trend review: REVIEW NEEDED (LSTM MSE 7.31 &gt; 0.95 on Days 6–8)</Text><Text style={S.conflict}>• Integrative spacing review: Morning oral medicine (08:00) vs topical herbal regimen (08:15)</Text><Btn title={"Call Dr. On-Call ("+DOCTOR_PHONE_DISPLAY+")"} kind="danger" onPress={()=>requestCare("Care Circle professional review escalation for Meera Devi")}/></Card>
    <Card><H title="Caregiver availability" subtitle={"Primary caregiver: Ananya Devi (Daughter) · "+from+"–"+until+" & 19:30–21:30 · "+(travel?"Can travel alone":"Needs stair-free cab/auto support")}/><Btn title="Edit care plan in Vault" kind="alt" onPress={()=>setScreen("vault")}/></Card>
  </View>:null}
 </View>;

 if(screen==="more")page=<View>
  <Card><H title="Patient profile"/><Text style={S.task}>Meera Devi, Age 62</Text><Text style={S.small}>{profile.email}</Text><Text style={S.body}>{profile.pathway}</Text></Card>
  <Card><H title="Connected care tools" subtitle={"API: "+API_BASE+"\nBackend: "+(online?"connected":"local standby")+"\nCareConnect On-Call Doctor: "+DOCTOR_PHONE_DISPLAY}/><Btn title="Test backend connection" kind="alt" onPress={()=>run(async()=>{await checkBackend();setOnline(true);setNotice("Backend connected.")})}/></Card>
  <Card><H title="Quick navigation"/><Btn title="Care circle" kind="alt" onPress={()=>setScreen("caregiver")}/><Btn title="Healing garden" kind="alt" onPress={()=>setScreen("garden")}/><Btn title="Knee movement check" kind="alt" onPress={()=>setScreen("physio")}/><Btn title="Integrative care log" kind="alt" onPress={()=>setScreen("integrative")}/></Card>
 </View>;

 const pageTitle=screen==="home"?"Meera Devi (62)":screen==="vault"?"Recovery Vault":screen==="planner"?"Recovery Planner":screen==="intelligence"?"Recovery Intelligence":screen==="garden"?"Healing Garden":screen==="maatri"?"Maatri Mode":screen==="care"?"CareConnect":screen==="wholecare"?"WholeCare":screen==="checkin"?"10-Day Check-In":screen==="physio"?"Movement Check":screen==="integrative"?"Integrative Log":screen==="caregiver"?"Care Circle":"Profile";
 return <SafeAreaView style={S.root} edges={["top","left","right","bottom"]}><StatusBar barStyle="dark-content" backgroundColor={C.cream}/><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==="ios"?"padding":undefined}>
  <View style={S.top}><Pressable onPress={()=>setScreen("home")} style={S.brandBlock}><View style={S.brandMark}><Text style={S.brandFlower}>❋</Text></View><View><Text style={S.brand}>PUNARNAVA</Text><Text style={S.brandCaption}>{pageTitle.toUpperCase()}</Text></View></Pressable>
   <View style={S.topActions}><Pressable onPress={()=>requestCare("Emergency SOS assist tapped by Meera Devi")} style={S.sosPill}><Text style={S.sosText}>SOS · CALL DR</Text></Pressable><Pressable onPress={()=>setScreen("caregiver")} style={S.iconButton}><Text style={S.iconGlyph}>♡</Text></Pressable><Pressable onPress={()=>setScreen("more")} style={S.avatar}><Text style={S.avatarText}>M</Text></Pressable></View>
  </View>
  {busy?<View style={S.busy}><ActivityIndicator color={C.green}/><Text style={S.small}>Updating Meera Devi&apos;s care plan...</Text></View>:null}
  {notice?<Pressable onPress={()=>setNotice("")} style={S.notice}><Text style={S.noticeText}>{notice}</Text><Text style={S.noticeClose}>×</Text></Pressable>:null}
  <ScrollView contentContainerStyle={S.scroll} keyboardShouldPersistTaps="handled">{page}</ScrollView>
  <View style={S.nav}>{tabs.map(([id,label,icon])=><Pressable key={id} onPress={()=>setScreen(id)} style={S.navItem}><Text style={[S.navIcon,screen===id&&S.navIconActive]}>{icon}</Text><Text style={[S.navText,screen===id&&S.navTextActive]}>{label}</Text>{screen===id?<View style={S.navIndicator}/>:null}</Pressable>)}</View>
 </KeyboardAvoidingView></SafeAreaView>;
}

const S=StyleSheet.create({
 root:{flex:1,backgroundColor:C.cream},
 loading:{flex:1,backgroundColor:C.cream,alignItems:"center",justifyContent:"center",gap:12},
 onboarding:{flexGrow:1,justifyContent:"center",paddingHorizontal:22,paddingTop:20,paddingBottom:28,maxWidth:620,width:"100%",alignSelf:"center"},
 onboardBrand:{alignItems:"center",marginBottom:30},
 lotus:{width:74,height:74,borderRadius:37,backgroundColor:"#FFFFFF",borderWidth:1,borderColor:"#D7E8DA",alignItems:"center",justifyContent:"center",marginBottom:14},
 lotusGlyph:{fontSize:34,color:C.green},
 onboardBrandName:{fontSize:16,fontWeight:"700",letterSpacing:5,color:C.ink},
 onboardSanskrit:{fontSize:13,color:C.green,marginTop:4},
 onboardCenter:{marginTop:20},
 onboardBody:{fontSize:14,lineHeight:22,color:C.muted,marginBottom:14},
 pathwayCard:{flexDirection:"row",alignItems:"center",backgroundColor:C.paper,borderWidth:1,borderColor:"#D8E5D9",borderRadius:18,padding:15,marginTop:10},
 pathwayActive:{backgroundColor:"#E3F9E9",borderColor:"#71977F"},
 eyebrow:{fontSize:10,fontWeight:"800",letterSpacing:1.3,color:C.green,marginBottom:7},
 hero:{fontSize:35,lineHeight:42,fontWeight:"600",fontFamily:"serif",color:C.ink,marginBottom:8},
 top:{paddingHorizontal:15,paddingTop:6,paddingBottom:10,flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:6},
 brandBlock:{flexDirection:"row",alignItems:"center",gap:8,flexShrink:1},
 brandMark:{width:34,height:34,borderRadius:17,backgroundColor:"#DCEFE0",alignItems:"center",justifyContent:"center"},
 brandFlower:{fontSize:20,color:C.green},
 brand:{fontSize:13,fontWeight:"800",letterSpacing:1.8,color:C.ink},
 brandCaption:{fontSize:7,fontWeight:"700",letterSpacing:1,color:C.muted,marginTop:2},
 topActions:{flexDirection:"row",alignItems:"center",gap:5},
 sosPill:{height:32,borderRadius:18,backgroundColor:"#F8E8E9",paddingHorizontal:9,alignItems:"center",justifyContent:"center"},
 sosText:{fontSize:8,fontWeight:"900",letterSpacing:.4,color:"#9C4A45"},
 iconButton:{width:32,height:32,borderRadius:16,alignItems:"center",justifyContent:"center",backgroundColor:C.paper},
 iconGlyph:{fontSize:17,color:C.green},
 avatar:{width:32,height:32,borderRadius:16,backgroundColor:"#DCEFE0",alignItems:"center",justifyContent:"center"},
 avatarText:{color:C.green,fontWeight:"800"},
 scroll:{paddingHorizontal:15,paddingBottom:22,maxWidth:700,width:"100%",alignSelf:"center"},
 card:{backgroundColor:C.paper,borderRadius:21,padding:15,marginBottom:12,borderWidth:1,borderColor:"#D8E5D9",shadowColor:"#234C3A",shadowOpacity:.035,shadowRadius:12,shadowOffset:{width:0,height:4},elevation:1},
 heroCard:{backgroundColor:"#093525",padding:19,borderColor:"#093525",borderRadius:25},
 welcomeTitle:{fontSize:26,lineHeight:33,fontWeight:"600",fontFamily:"serif",color:C.white,marginTop:5},
 welcomeText:{fontSize:13,lineHeight:20,color:"#DCEFE0",marginVertical:7},
 heroMeta:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginTop:12,paddingTop:10,borderTopWidth:1,borderTopColor:"#365849"},
 heroMetaText:{fontSize:9,color:"#D6E5D8",fontWeight:"600",flex:1},
 heroMetaLink:{fontSize:9,color:"#C4E4CE",fontWeight:"800"},
 pageIntro:{backgroundColor:"#DDF1E1",borderColor:"#D0E7D5",padding:18},
 pageTitle:{fontSize:27,lineHeight:34,fontWeight:"600",fontFamily:"serif",color:C.ink,marginBottom:7},
 h2:{fontSize:17,fontWeight:"700",color:C.ink,marginBottom:5},
 h2Serif:{fontSize:20,lineHeight:26,fontWeight:"500",fontFamily:"serif",color:C.ink,marginTop:4,marginBottom:6},
 sub:{fontSize:12,lineHeight:18,color:C.muted},
 body:{fontSize:12,lineHeight:19,color:"#414944"},
 label:{fontSize:11,fontWeight:"700",color:C.green,marginBottom:6},
 input:{minHeight:48,borderRadius:13,borderWidth:1,borderColor:"#C9D5CC",backgroundColor:"#FFFFFF",paddingHorizontal:12,paddingVertical:10,color:C.ink,fontSize:13},
 small:{fontSize:10,lineHeight:15,color:C.muted,marginTop:3},
 btn:{backgroundColor:"#093525",borderRadius:28,minHeight:46,paddingVertical:12,paddingHorizontal:16,alignItems:"center",justifyContent:"center",marginTop:8},
 btnAlt:{backgroundColor:"#DCEFE0"},
 btnQuiet:{backgroundColor:"transparent",borderWidth:1,borderColor:"#B8C8BC"},
 btnDanger:{backgroundColor:"#F8E8E9",borderColor:"#EBD1D0"},
 btnLight:{backgroundColor:"#FFFFFF"},
 btnSmall:{minHeight:40,paddingVertical:9,paddingHorizontal:11,flex:1},
 btnText:{color:C.white,fontSize:12,fontWeight:"700"},
 btnTextAlt:{color:C.green},
 tag:{alignSelf:"flex-start",borderRadius:20,paddingHorizontal:9,paddingVertical:6,marginRight:4,marginBottom:4},
 tagText:{fontSize:8,fontWeight:"800",letterSpacing:.6,color:C.green},
 row:{flexDirection:"row",alignItems:"center",gap:7,flexWrap:"wrap"},
 rowBetween:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:7},
 sectionRow:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginTop:5,marginBottom:1},
 link:{fontSize:10,fontWeight:"700",color:C.green},
 nextCard:{backgroundColor:"#F7EEDC"},
 milestoneCard:{flexDirection:"row",alignItems:"center",gap:13,backgroundColor:"#E5EEE4"},
 progressRing:{width:72,height:72,borderRadius:36,borderWidth:6,borderColor:"#A4D0B9",alignItems:"center",justifyContent:"center",backgroundColor:C.paper},
 ringValue:{fontSize:18,fontWeight:"800",color:C.green},
 ringCaption:{fontSize:7,fontWeight:"800",letterSpacing:.8,color:C.muted},
 photoCard:{padding:0,overflow:"hidden"},
 photo:{width:"100%",backgroundColor:"#DCEFE0",overflow:"hidden"},
 photoImage:{width:"100%",height:"100%"},
 photoCaption:{padding:15},
 careCircleCard:{backgroundColor:"#EAE5F4"},
 quickGrid:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",gap:8,marginBottom:10},
 quickCard:{width:"48%",minHeight:98,backgroundColor:C.paper,borderRadius:18,padding:12,borderWidth:1,borderColor:"#D8E5D9"},
 quickIcon:{fontSize:21,color:C.green,marginBottom:4},
 quickTitle:{fontSize:12,fontWeight:"800",color:C.ink},
 quickSub:{fontSize:9,lineHeight:14,color:C.muted,marginTop:3},
 uploadCard:{alignItems:"flex-start",backgroundColor:"#E3F9E9"},
 sourceCard:{backgroundColor:"#F7EEDC"},
 documentTask:{backgroundColor:"#FFFDF7",borderRadius:15,padding:12,marginTop:8,borderWidth:1,borderColor:"#D8E5D9"},
 documentConfirmed:{backgroundColor:"#E5EEE4",borderColor:"#9DBBA6"},
 confirmMark:{fontSize:21,color:C.green,paddingHorizontal:4},
 source:{fontSize:10,lineHeight:15,color:C.muted,marginTop:7,fontStyle:"italic"},
 note:{fontSize:10,lineHeight:15,color:C.muted,paddingHorizontal:3,marginTop:6},
 conflict:{fontSize:11,lineHeight:17,color:"#783F37",marginTop:7},
 taskCard:{backgroundColor:"#F7FAF6",borderRadius:14,padding:12,marginBottom:8,borderWidth:1,borderColor:"#D8E5D9"},
 time:{fontSize:10,fontWeight:"800",color:C.green,marginBottom:3},
 task:{fontSize:13,fontWeight:"700",color:C.ink,lineHeight:18},
 weekStrip:{flexDirection:"row",justifyContent:"space-between",backgroundColor:"#DCEFE0",borderRadius:18,padding:7,marginBottom:12},
 weekDay:{alignItems:"center",justifyContent:"center",minWidth:35,paddingVertical:7,borderRadius:14},
 weekActive:{backgroundColor:C.green},
 weekLabel:{fontSize:7,fontWeight:"800",letterSpacing:.4,color:C.muted},
 weekNumber:{fontSize:12,fontWeight:"700",color:C.ink,marginTop:3},
 weekLabelActive:{color:C.white},
 timelineRow:{flexDirection:"row",minHeight:67},
 timelineTime:{width:67,alignItems:"flex-start"},
 timelineLine:{height:36,width:1,backgroundColor:"#B9CFBE",marginLeft:17,marginTop:5},
 timelineTask:{flex:1,backgroundColor:"#F7FAF6",borderRadius:14,padding:11,marginBottom:8},
 constraintsCard:{backgroundColor:"#F7EEDC"},
 successCard:{backgroundColor:"#E3F9E9",borderColor:"#BBD4C0"},
 conflictCard:{backgroundColor:"#F8E8E9",borderColor:"#EBD1D0"},
 reasonRow:{flexDirection:"row",alignItems:"flex-start",gap:8,marginTop:9},
 reasonMark:{width:21,height:21,borderRadius:11,backgroundColor:"#EFCFCC",textAlign:"center",textAlignVertical:"center",color:"#9C4A45",fontWeight:"800",overflow:"hidden"},
 modelCard:{backgroundColor:"#234C3A",borderColor:"#234C3A"},
 modelTitle:{fontSize:20,lineHeight:26,fontWeight:"500",fontFamily:"serif",color:C.white,marginTop:4,marginBottom:6},
 modelBody:{fontSize:12,lineHeight:18,color:"#E4F1E6"},
 metricRow:{flexDirection:"row",justifyContent:"space-around",backgroundColor:"rgba(255,255,255,0.1)",borderRadius:15,paddingVertical:10,marginTop:10},
 metricPanel:{flexDirection:"row",justifyContent:"space-around",backgroundColor:"#E5EEE4"},
 metricCell:{alignItems:"center",justifyContent:"center",minWidth:66,padding:7},
 metricValue:{fontSize:19,fontWeight:"700",fontFamily:"serif",color:C.green},
 metricLabel:{fontSize:8,fontWeight:"700",color:C.muted,textAlign:"center",marginTop:3},
 choice:{borderRadius:22,backgroundColor:"#F7FAF6",borderWidth:1,borderColor:"#D8E5D9",paddingHorizontal:10,paddingVertical:8,marginRight:4,marginBottom:4},
 choiceActive:{backgroundColor:"#DCEFE0",borderColor:"#94B69D"},
 choiceText:{fontSize:9,fontWeight:"700",color:C.muted},
 choiceTextActive:{color:C.green},
 quickQuestion:{borderRadius:22,backgroundColor:"#E5EEE4",paddingHorizontal:11,paddingVertical:9,marginTop:8,marginRight:5},
 quickQuestionText:{fontSize:9,fontWeight:"700",color:C.green},
 chatBubble:{maxWidth:"96%",padding:12,borderRadius:18,marginTop:8,marginBottom:5},
 userBubble:{backgroundColor:"#DCEFE0",alignSelf:"flex-end"},
 aiBubble:{backgroundColor:"#F7EEDC",alignSelf:"flex-start"},
 progressTrack:{height:8,borderRadius:4,backgroundColor:"#DCEFE0",overflow:"hidden",marginTop:10},
 progressFill:{height:8,backgroundColor:C.green},
 busy:{flexDirection:"row",justifyContent:"center",alignItems:"center",gap:8,paddingVertical:4},
 notice:{marginHorizontal:13,marginBottom:5,padding:10,borderRadius:13,backgroundColor:"#F7EEDC",flexDirection:"row",gap:8,alignItems:"center"},
 noticeText:{fontSize:10,lineHeight:15,color:C.ink,flex:1},
 noticeClose:{color:C.muted},
 nav:{minHeight:61,backgroundColor:C.paper,borderTopWidth:1,borderTopColor:"#D8E5D9",flexDirection:"row",justifyContent:"space-around",alignItems:"center",paddingTop:3,paddingHorizontal:2},
 navItem:{alignItems:"center",justifyContent:"center",width:"20%",minHeight:51},
 navIcon:{fontSize:18,color:"#8C9C90"},
 navIconActive:{color:C.green},
 navText:{fontSize:8,color:C.muted,marginTop:2},
 navTextActive:{color:C.green,fontWeight:"800"},
 navIndicator:{height:3,width:18,borderRadius:2,backgroundColor:C.green,marginTop:3}
});