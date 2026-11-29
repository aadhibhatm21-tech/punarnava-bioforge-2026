import Constants from "expo-constants";
const hostUri = Constants.expoConfig?.hostUri || "";
const metroAddress = hostUri.replace(/^[a-z]+:\/\//i, "").split("/")[0];
const metroHost = metroAddress.startsWith("[")
  ? metroAddress.slice(1, metroAddress.indexOf("]"))
  : metroAddress.split(":")[0];
const inferredApi = metroHost && metroHost !== "localhost" && metroHost !== "127.0.0.1"
  ? "http://" + metroHost + ":8000"
  : "";
export const API_BASE=(inferredApi||process.env.EXPO_PUBLIC_API_URL||"http://127.0.0.1:8000").replace(/\/$/,"");
const url=(p)=>API_BASE+(p.startsWith("/")?p:"/"+p);
async function req(path,opts={}){let r;try{r=await fetch(url(path),{...opts,headers:{Accept:"application/json",...(opts.headers||{})}})}catch{throw Error("Cannot reach backend at "+API_BASE+". Start the backend on port 8000 and keep the phone and laptop on the same Wi-Fi.")}const t=await r.text();let d;try{d=t?JSON.parse(t):{}}catch{d=t}if(!r.ok)throw Error(typeof d?.detail==="string"?d.detail:"Backend HTTP "+r.status);return d}
export const checkBackend=()=>req("/health");
export const extractText=(text)=>req("/extract-discharge",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({document_id:"mobile-demo",text})});
export const uploadDischarge=(a)=>{const f=new FormData();f.append("file",{uri:a.uri,name:a.name||"discharge-document",type:a.mimeType||a.type||"application/octet-stream"});return req("/extract-discharge/upload",{method:"POST",body:f})};
export const checkFeasibility=(tasks,constraints)=>req("/check-feasibility",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tasks,constraints})});
export const analyzeTrends=(data)=>req("/analyze-trends",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
export const askMaatri=(data)=>req("/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
export const transcribe=(a)=>{const f=new FormData();f.append("file",{uri:a.uri,name:a.name||"maatri-checkin.m4a",type:a.mimeType||"audio/m4a"});f.append("language_code","en-IN");return req("/maatri/stt",{method:"POST",body:f})};
export const synthesize=(text,tone="gentle")=>req("/maatri/tts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text,tone})});
export const requestCareConnect=(data)=>req("/careconnect/requests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
export const evaluatePhysio=(data)=>req("/evaluate-physio",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
export const uploadPhysioImage=(a)=>{const f=new FormData();f.append("file",{uri:a.uri,name:a.name||"synthetic-knee-pose.jpg",type:a.mimeType||"image/jpeg"});return req("/evaluate-physio/image",{method:"POST",body:f})};
export const checkIntegrative=(data)=>req("/check-integrative",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
export const audioUrl=(p)=>url(p);

