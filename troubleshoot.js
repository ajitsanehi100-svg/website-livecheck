(() => {
 "use strict";
 const $ = id => document.getElementById(id);
 const records = [];
 const initial = new URLSearchParams(location.search).get("url");
 if (initial) { try { $("target").value = new URL(initial).href; } catch (_) {} }
 let busy = false;
 function stamp(){return new Date().toISOString()}
 function log(level,message,data){
   const entry={time:stamp(),level,message,...(data===undefined?{}:{data})};
   records.push(entry);
   $("logs").textContent=records.map(x=>JSON.stringify(x)).join("\n");
   $("logs").scrollTop=$("logs").scrollHeight;
 }
 function card(title,value,kind){
   const d=document.createElement("div");d.className="result";
   const b=document.createElement("b");b.textContent=title;
   const s=document.createElement("span");s.className=kind||"muted";s.textContent=value;
   d.append(b,s);return d;
 }
 function normalize(raw){
   let u;
   try{u=new URL(raw.trim())}catch(_){throw new Error("Enter a valid URL including https:// or http://")}
   if(!["http:","https:"].includes(u.protocol))throw new Error("Only HTTP and HTTPS URLs are supported");
   if(u.username||u.password)throw new Error("URLs containing embedded credentials are not supported");
   return u;
 }
 async function run(){
   if(busy)return;
   let target;
   try{target=normalize($("target").value)}catch(e){$("status").textContent=e.message;return}
   busy=true;$("run").disabled=true;$("results").replaceChildren();
   records.length=0;
   const start=performance.now();
   $("status").textContent="Running browser-side diagnostics…";
   log("INFO","Diagnostic started",{url:target.href,origin:location.origin});
   // Cross-origin fetch may be blocked by CORS. Preserve this as a browser observation, not a reachability verdict.
   try{
     const controller=new AbortController();
     const timer=setTimeout(()=>controller.abort(),12000);
     const before=performance.now();
     const response=await fetch(target.href,{method:"GET",mode:"cors",cache:"no-store",redirect:"follow",signal:controller.signal});
     clearTimeout(timer);
     const elapsed=Math.round(performance.now()-before);
     const headers={};
     for(const name of ["content-type","content-length","cache-control","server","strict-transport-security","location"]){
       const value=response.headers.get(name);if(value!==null)headers[name]=value;
     }
     $("results").append(card("Browser fetch",response.status+" "+response.statusText+" · "+elapsed+" ms",response.ok?"ok":"warn"));
     log("INFO","Browser fetch completed",{status:response.status,statusText:response.statusText,elapsedMs:elapsed,finalUrl:response.url,redirected:response.redirected,visibleHeaders:headers});
     // Resource timing reports only information the browser exposes for this origin.
     const timing=performance.getEntriesByType("resource").filter(x=>x.name===response.url||x.name===target.href).slice(-3).map(x=>({name:x.name,duration:Math.round(x.duration),transferSize:x.transferSize,encodedBodySize:x.encodedBodySize,decodedBodySize:x.decodedBodySize}));
     $("results").append(card("HTTP response",response.status+" "+response.statusText,response.ok?"ok":"warn"));
     $("results").append(card("Browser timing",elapsed+" ms","muted"));
     log("INFO","Resource timing snapshot",timing);
     $("results").append(card("TLS certificate","Browser JavaScript does not expose certificate chain or issuer.","warn"));
   }catch(e){
     const elapsed=Math.round(performance.now()-start);
     const category=e.name==="AbortError"?"TIMEOUT":e instanceof TypeError?"CORS_OR_NETWORK_ERROR":e.name||"ERROR";
     $("results").append(card("Browser fetch",category+" — "+e.message,"bad"));
     $("results").append(card("Browser timing",elapsed+" ms until failure","muted"));
     $("results").append(card("TLS certificate","Not readable from page JavaScript; use backend TLS probe or local CDP helper.","warn"));
     log("ERROR","Browser fetch did not return a readable response",{category,name:e.name,message:e.message,elapsedMs:elapsed,interpretation:"CORS, DNS, TLS, proxy, network failure and browser policy can look similar here; this is not a definitive root cause."});
   }
   $("results").append(card("DNS / TCP","Not measured by this browser page. Requires a server-side probe.","warn"));
   $("results").append(card("Console / network log","Not available for a separately opened tab without local Chrome CDP instrumentation.","warn"));
   log("INFO","Diagnostic completed",{totalMs:Math.round(performance.now()-start),notes:["No private/internal address probing is performed.","Browser CORS failures are not treated as server downtime.","No organization proxy policy verdict is inferred."]});
   $("status").textContent="Completed · "+records.length+" evidence entries. Some checks require the secured backend and local helper.";
   busy=false;$("run").disabled=false;
 }
 $("run").addEventListener("click",run);
 $("target").addEventListener("keydown",e=>{if(e.key==="Enter")run()});
 $("open").addEventListener("click",()=>{
   try{const u=normalize($("target").value);window.open(u.href,"_blank","noopener,noreferrer");log("INFO","Opened target in a separate tab",{url:u.href});}
   catch(e){$("status").textContent=e.message}
 });
 $("copy").addEventListener("click",async()=>{
   try{await navigator.clipboard.writeText($("logs").textContent);$("status").textContent="Logs copied."}
   catch(e){$("status").textContent="Clipboard unavailable. Use Download JSON."}
 });
 $("download").addEventListener("click",()=>{
   const payload={generatedAt:stamp(),page:location.href,target:$("target").value,records};
   const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
   const url=URL.createObjectURL(blob),a=document.createElement("a");
   a.href=url;a.download="url-diagnostics-"+Date.now()+".json";a.click();URL.revokeObjectURL(url);
 });

 // Extension bridge for local Chrome DevTools Protocol capture.
 let extensionReady=false, networkCaptureId=null, networkSnapshot=null, pollHandle=null;
 window.addEventListener("message",event=>{
   if(event.source!==window||event.origin!==location.origin)return;
   const d=event.data||{};
   if(d.source==="ZTSA_EXTENSION"&&d.type==="READY"){extensionReady=true;$("networkStatus").textContent="AISecureCloud extension connected. Developer Mode capture is available.";}
 });
 function extensionCommand(type,extra={}){
   return new Promise((resolve,reject)=>{
     const requestId="req-"+Date.now()+"-"+Math.random().toString(36).slice(2);
     const timer=setTimeout(()=>{window.removeEventListener("message",handler);reject(new Error("Extension did not respond. Check that the AISecureCloud extension is installed and enabled."));},8000);
     function handler(e){if(e.source!==window||e.origin!==location.origin)return;const d=e.data||{};if(d.source!=="ZTSA_EXTENSION"||d.type!=="COMMAND_RESULT"||d.requestId!==requestId)return;clearTimeout(timer);window.removeEventListener("message",handler);if(!d.ok)reject(new Error(d.error||"Extension command failed."));else resolve(d);}
     window.addEventListener("message",handler);
     window.postMessage({source:"ZTSA_WEBSITE",type,requestId,...extra},location.origin);
   });
 }
 function networkCard(title,value){const d=document.createElement("div");d.className="result";const b=document.createElement("b");b.textContent=title;const s=document.createElement("span");s.className="muted";s.textContent=value;d.append(b,s);return d;}
 function renderNetwork(s){
   networkSnapshot=s;
   const entries=s.entries||[], errors=entries.filter(e=>e.response&&e.response.status>=400).length;
   const failed=entries.filter(e=>e.failed).length, redirects=entries.filter(e=>e.redirected||e.response?.status>=300&&e.response?.status<400).length;
   $("networkMetrics").replaceChildren(networkCard("Requests",String(entries.length)),networkCard("HTTP errors",String(errors)),networkCard("Failed / blocked",String(failed)),networkCard("Redirects",String(redirects)));
   const body=$("networkRows");body.replaceChildren();
   for(const e of entries){
     const tr=document.createElement("tr"), vals=[e.type||"Other",e.request?.method||"—",e.response?.status??(e.failed?"FAILED":"PENDING"),e.request?.url||"",e.response?.timing?.dnsMs??"—",e.response?.timing?.connectMs??"—",e.response?.timing?.tlsMs??"—",e.failed?.blockedReason||e.failed?.errorText||(e.finished?"Complete":"Pending")];
     for(const v of vals){const td=document.createElement("td");td.textContent=String(v);td.style.borderBottom="1px solid #e5eaf1";td.style.padding="7px";td.style.maxWidth="320px";td.style.overflowWrap="anywhere";tr.append(td);}body.append(tr);
   }
   $("exportHar").disabled=!entries.length;$("exportNetworkJson").disabled=!entries.length;
   $("networkStatus").textContent="Capture "+s.status+" · "+entries.length+" requests · "+(s.completedAt?"completed "+s.completedAt:"capturing live")+(s.error?" · "+s.error:"");
 }
 function harHeaderList(h){const secret=/^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token)$/i;return Object.entries(h||{}).filter(([k])=>!secret.test(k)).map(([name,value])=>({name,value:String(value)}));}
 function safeHarUrl(raw){try{const u=new URL(raw);const secret=/^(token|access_token|id_token|refresh_token|password|passwd|secret|api[_-]?key|auth|code|session|sig|signature)$/i;for(const k of [...u.searchParams.keys()])if(secret.test(k))u.searchParams.set(k,"[REDACTED]");return u.href;}catch(_){return raw;}}
 function downloadBlob(name,content,type){const blob=new Blob([content],{type}),u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 function toHar(s){
   const entries=(s.entries||[]).map(e=>{
     const t=e.response?.timing||{}, total=e.response?.timing?.waitMs||0;
     const dns=t.dnsMs??-1, connect=t.connectMs??-1, ssl=t.tlsMs??-1;
     const headers=harHeaderList(e.request?.headers);
     const responseHeaders=harHeaderList(e.response?.headers);
     return {startedDateTime:e.wallTime?new Date(e.wallTime*1000).toISOString():s.startedAt,time:total>=0?total:0,request:{method:e.request?.method||"GET",url:safeHarUrl(e.request?.url||""),httpVersion:e.response?.protocol||"HTTP/1.1",headers,queryString:[],cookies:[],headersSize:-1,bodySize:-1},response:{status:e.response?.status||0,statusText:e.response?.statusText||e.failed?.errorText||"",httpVersion:e.response?.protocol||"HTTP/1.1",headers:responseHeaders,cookies:[],content:{size:e.encodedDataLength||0,mimeType:e.response?.mimeType||"application/octet-stream"},redirectURL:"",headersSize:-1,bodySize:-1},cache:{},timings:{blocked:-1,dns,connect,ssl,send:-1,wait:total,receive:-1},serverIPAddress:e.response?.remoteIPAddress||"",connection:e.response?.remotePort?String(e.response.remotePort):"",_resourceType:e.type,_failed:e.failed||null,_securityDetails:e.response?.securityDetails||null,_redirected:!!e.redirected};
   });
   return {log:{version:"1.2",creator:{name:"AISecureCloud Developer Network Inspector",version:"2.2.0"},pages:[{startedDateTime:s.startedAt,id:s.captureId,title:s.url,pageTimings:{onContentLoad:-1,onLoad:-1}}],entries}};
 }
 async function startNetworkCapture(){
   if(!extensionReady){$("networkStatus").textContent="Extension not detected. Install/enable the AISecureCloud Chrome extension and reload this page.";return;}
   let target;try{target=normalize($("target").value);}catch(e){$("networkStatus").textContent=e.message;return;}
   $("networkCapture").disabled=true;$("stopNetwork").disabled=false;$("networkStatus").textContent="Starting local Chrome DevTools capture…";
   try{
     const r=await extensionCommand("START_DEVTOOLS_CAPTURE",{url:target.href});networkCaptureId=r.captureId;
     pollNetworkCapture();
   }catch(e){$("networkStatus").textContent=e.message;$("networkCapture").disabled=false;$("stopNetwork").disabled=true;}
 }
 async function pollNetworkCapture(){
   if(!networkCaptureId)return;
   try{
     const r=await extensionCommand("GET_DEVTOOLS_CAPTURE",{captureId:networkCaptureId});
     if(r.data)renderNetwork(r.data);
     if(r.data&&r.data.status==="capturing"){pollHandle=setTimeout(pollNetworkCapture,1300);}
     else{$("networkCapture").disabled=false;$("stopNetwork").disabled=true;clearTimeout(pollHandle);}
   }catch(e){$("networkStatus").textContent=e.message;$("networkCapture").disabled=false;$("stopNetwork").disabled=true;}
 }
 $("networkCapture").addEventListener("click",startNetworkCapture);
 $("stopNetwork").addEventListener("click",async()=>{if(!networkCaptureId)return;try{const r=await extensionCommand("STOP_DEVTOOLS_CAPTURE",{captureId:networkCaptureId});renderNetwork(r.data);$("networkCapture").disabled=false;$("stopNetwork").disabled=true;}catch(e){$("networkStatus").textContent=e.message;}});
 $("exportHar").addEventListener("click",()=>{if(networkSnapshot)downloadBlob("aisecure-network-"+Date.now()+".har",JSON.stringify(toHar(networkSnapshot),null,2),"application/json");});
 $("exportNetworkJson").addEventListener("click",()=>{if(networkSnapshot)downloadBlob("aisecure-network-"+Date.now()+".json",JSON.stringify(networkSnapshot,null,2),"application/json");});
\n log("INFO","Troubleshooting module loaded. Waiting for a target URL.");
})();