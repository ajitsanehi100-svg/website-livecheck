(() => {
 "use strict";
 const $ = id => document.getElementById(id);
 const records = [];\n const initial = new URLSearchParams(location.search).get("url");\n if (initial) { try { $("target").value = new URL(initial).href; } catch (_) {} }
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
 log("INFO","Troubleshooting module loaded. Waiting for a target URL.");
})();