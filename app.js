(()=>{const $=id=>document.getElementById(id);let items=JSON.parse(localStorage.getItem("ztsa_items")||"null")||INITIAL_ITEMS.map(x=>({...x})),selected=new Set(),active=null;const save=()=>localStorage.setItem("ztsa_items",JSON.stringify(items)),cats=()=>[...new Set(["Uncategorized",...items.map(x=>x.category).filter(Boolean)])].sort();function fill(){for(const id of ["newCategory","categoryFilter"]){const e=$(id),v=e.value;e.innerHTML=id==="categoryFilter"?'<option value="">All categories</option>':"";cats().forEach(c=>e.add(new Option(c,c)));if(v)e.value=v}fillDeleteCategory()}function fillDeleteCategory(){const e=$("deleteCategorySelect");if(!e)return;const v=e.value;e.innerHTML='<option value="">Select category</option>';cats().filter(c=>c!=="Uncategorized").forEach(c=>e.add(new Option(c,c)));if(v)e.value=v}function deleteCategory(){const e=$("deleteCategorySelect"),category=e?.value,status=$("categoryDeleteStatus");if(!category){if(status)status.textContent="Please select a category.";return}const count=items.filter(x=>x.category===category).length;if(!confirm(`Delete category "${category}"? ${count} URL(s) will be moved to Uncategorized. No URLs or test results will be deleted.`))return;items=items.map(x=>x.category===category?{...x,category:"Uncategorized"}:x);selected.clear();save();fill();fillDeleteCategory();render();if(status)status.textContent=`Category "${category}" deleted. ${count} URL(s) moved to Uncategorized.`}function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}function filtered(){let q=$("search").value.toLowerCase(),c=$("categoryFilter").value,s=$("statusFilter").value;return items.filter(x=>(!q||(x.name+" "+x.url+" "+x.category).toLowerCase().includes(q))&&(!c||x.category===c)&&(!s||x.status===s))}function render(){let c={"Total":items.length,"Not tested":0,"Allowed":0,"Blocked":0,"Unconfirmed":0};items.forEach(x=>{if(x.status==="NOT TESTED")c["Not tested"]++;else if(x.status==="ACCESS ALLOWED")c.Allowed++;else if(x.status==="BLOCKED")c.Blocked++;else if(x.status==="UNCONFIRMED")c.Unconfirmed++});$("metrics").innerHTML=Object.entries(c).map(([k,v])=>`<div class="metric"><strong>${v}</strong><span>${k}</span></div>`).join("");$("rows").innerHTML=filtered().map(x=>`<tr><td><input type="checkbox" data-check="${x.id}" ${selected.has(x.id)?"checked":""}></td><td>${x.id}</td><td><b>${esc(x.name)}</b><br><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.url)}</a><br><small>${esc(x.detail||"")}</small>${x.evidence?'<br><small>Page: '+esc(x.evidence.title||"N/A")+' · Text: '+esc(x.evidence.pageTextLength??"N/A")+' chars · HTTP: '+esc(x.evidence.httpStatus||"Not captured")+' · TLS: '+esc(x.evidence.tlsStatus||"Not captured")+'</small>':""}</td><td>${esc(x.category)}</td><td><span class="badge ${x.status==="ACCESS ALLOWED"?"allowed":x.status==="BLOCKED"?"blocked":x.status==="UNCONFIRMED"?"unknown":"pending"}">${esc(x.status)}</span><br><small>${x.timestamp?new Date(x.timestamp).toLocaleString():""}</small></td><td class="actions"><button data-open="${x.id}">Open</button><button data-result="ACCESS ALLOWED" data-id="${x.id}">Allowed</button><button data-result="BLOCKED" data-id="${x.id}">Blocked</button><button data-result="UNCONFIRMED" data-id="${x.id}">Unconfirmed</button></td></tr>`).join("");$("rows").querySelectorAll("[data-check]").forEach(e=>e.onchange=()=>e.checked?selected.add(+e.dataset.check):selected.delete(+e.dataset.check));$("rows").querySelectorAll("[data-open]").forEach(e=>e.onclick=()=>openItem(+e.dataset.open));$("rows").querySelectorAll("[data-result]").forEach(e=>e.onclick=()=>record(+e.dataset.id,e.dataset.result,"Manually recorded by reviewer."))}function record(id,status,detail){let x=items.find(i=>i.id===id);if(!x)return;x.status=status;x.detail=detail;x.timestamp=new Date().toISOString();x.evidence=null;if(active===id)active=null;save();render();$("progress").textContent=`Recorded ${x.name}: ${status}`}function openItem(id){let x=items.find(i=>i.id===id);if(!x)return;let w=window.open(x.url,"_blank","noopener");if(!w){$("progress").textContent="Popup blocked. Allow pop-ups, then retry.";return}active=id;$("progress").textContent=`Opened ${x.url}. Inspect it and record a result here.`}$("openNext").onclick=()=>{let x=items.find(i=>i.status==="NOT TESTED");x?openItem(x.id):$("progress").textContent="No untested URLs remain."};$("reset").onclick=()=>{items.forEach(x=>Object.assign(x,{status:"NOT TESTED",detail:"Not tested yet",timestamp:""}));save();render()};$("export").onclick=()=>{let r=[["Name","Category","URL","Result","Details","Timestamp","Page Title","Final URL","Page Text Length","HTTP Status","TLS Status","Policy Verdict","Tab Close Seconds"],...items.map(x=>[x.name,x.category,x.url,x.status,x.detail,x.timestamp,x.evidence?.title||"",x.evidence?.finalUrl||"",x.evidence?.pageTextLength??"",x.evidence?.httpStatus||"Not captured",x.evidence?.tlsStatus||"Not captured",x.evidence?.policyVerdict||"",x.evidence?.closeAfterSeconds??""]) ],csv=r.map(a=>a.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n"),u=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");a.href=u;a.download="ZTSA_Web_Access_Audit.csv";a.click();URL.revokeObjectURL(u)};$("search").oninput=render;$("categoryFilter").onchange=render;$("statusFilter").onchange=render;$("selectVisible").onclick=()=>{filtered().forEach(x=>selected.add(x.id));render()};$("clearSelection").onclick=()=>{selected.clear();render()};$("all").onchange=e=>{filtered().forEach(x=>e.target.checked?selected.add(x.id):selected.delete(x.id));render()};$("add").onclick=()=>{let u=$("newUrl").value.trim();if(!u)return;u=/^https?:\/\//i.test(u)?u:"https://"+u;if(items.some(x=>x.url.toLowerCase()===u.toLowerCase())){$("importStatus").textContent="Duplicate URL skipped.";return}items.push({id:Math.max(0,...items.map(x=>x.id))+1,name:$("newName").value.trim()||u,category:$("newCategory").value||"Custom",url:u,status:"NOT TESTED",detail:"Not tested yet",timestamp:""});save();fill();render();$("newName").value=$("newUrl").value=""};$("fileImport").onchange=async e=>{let f=e.target.files[0];if(!f)return;let lines=(await f.text()).split(/\r?\n/).filter(Boolean),head=lines[0].split(/[\t,]/).map(x=>x.toLowerCase().replace(/"/g,"")),has=head.some(x=>/url|domain/.test(x)),n=0;for(let line of lines.slice(has?1:0)){let cols=line.split(/[\t,]/).map(x=>x.trim().replace(/^["']|["']$/g,"")),idx=head.findIndex(x=>/url|domain/.test(x)),u=cols[has?idx:0];if(!u)continue;u=/^https?:\/\//i.test(u)?u:"https://"+u;if(items.some(x=>x.url.toLowerCase()===u.toLowerCase()))continue;let name=has?cols[head.findIndex(x=>x==="name")]||u:u,cat=has?cols[head.findIndex(x=>x==="category")]||$("newCategory").value||"Custom":$("newCategory").value||"Custom";items.push({id:Math.max(0,...items.map(x=>x.id))+1,name,category:cat,url:u,status:"NOT TESTED",detail:"Not tested yet",timestamp:""});n++}save();fill();render();$("importStatus").textContent=`Imported ${n} URL(s).`;e.target.value=""};
// Chrome extension bridge: enables the hosted frontend to launch tests in the user's browser.
let extensionReady=false,extensionRequestId=0;
const extensionPending=new Map();
function extensionCommand(type,payload={}){
 if(!extensionReady)return Promise.reject(new Error("Chrome extension is not connected. Install it and refresh this page."));
 const requestId=String(++extensionRequestId);
 return new Promise((resolve,reject)=>{
  extensionPending.set(requestId,{resolve,reject});
  window.postMessage({source:"ZTSA_WEBSITE",type,requestId,...payload},location.origin);
  setTimeout(()=>{const pending=extensionPending.get(requestId);if(pending){extensionPending.delete(requestId);reject(new Error("Chrome extension did not respond. Open chrome://extensions, reload AISecure, then refresh this website."));}},8000);
 });
}
function updateExtensionUi(){
 const status=$("extensionStatus"),all=$("extensionRunAll"),chosen=$("extensionRunSelected"),stop=$("extensionStop");
 if(status)status.textContent=extensionReady?"🟢 AISecure Chrome extension connected · automatic browser testing is ready":"⚪ Chrome extension not detected. Download, extract, Load unpacked, then refresh this page.";
 if(all)all.disabled=!extensionReady;
 if(chosen)chosen.disabled=!extensionReady;
 if(stop)stop.disabled=!extensionReady;
}
window.addEventListener("message",event=>{
 if(event.source!==window||event.origin!==location.origin)return;
 const data=event.data||{};
 if(data.source!=="ZTSA_EXTENSION")return;
 if(data.type==="READY"){
  extensionReady=true;updateExtensionUi();
  $("extensionProgress").textContent="Connected to Chrome extension v"+(data.version||"unknown")+". Browser tests can now be started from this page.";
 }
 if(data.type==="COMMAND_RESULT"&&data.requestId){
  const pending=extensionPending.get(data.requestId);
  if(pending){extensionPending.delete(data.requestId);data.ok?pending.resolve(data):pending.reject(new Error(data.error||"Chrome extension command failed."));}
 }
});
async function runInChrome(list){
 if(!extensionReady){$("extensionProgress").textContent="Extension not detected. Follow the installation steps on the download page, then refresh.";return;}
 if(!list.length){$("extensionProgress").textContent="No URLs selected to test.";return;}
 $("extensionRunAll").disabled=$("extensionRunSelected").disabled=true;
 $("extensionProgress").textContent="Sending "+list.length+" URL(s) to Chrome…";
 try{
  await extensionCommand("SET_ITEMS",{items:items.map(x=>({...x}))});
  const duration=Number($("tabDuration")?.value??10);
  await extensionCommand("SET_TAB_DURATION",{seconds:Math.max(0,Math.min(60,duration))});
  const started=await extensionCommand("START_TEST",{items:list.map(x=>({...x}))});
  $("extensionProgress").textContent="Chrome test running: "+(started.total||list.length)+" URL(s). Tab close delay: "+duration+" second(s). Keep Chrome open; results will sync back to this page.";
  let finished=false,rounds=0;
  while(!finished&&rounds++<1800){
   await new Promise(resolve=>setTimeout(resolve,1500));
   const state=await extensionCommand("GET_STATE");
   const byUrl=new Map((state.items||[]).map(x=>[String(x.url||"").toLowerCase(),x]));
   let changed=false;
   items=items.map(item=>{const result=byUrl.get(String(item.url||"").toLowerCase());if(!result||!result.timestamp)return item; if(item.status!==result.status||item.timestamp!==result.timestamp||item.detail!==result.detail){changed=true;return {...item,status:result.status,detail:result.detail,timestamp:result.timestamp,evidence:result.evidence||null};}return item;});
   if(changed){save();render();}
   finished=!state.running&&!(state.queue||[]).length;
   $("extensionProgress").textContent=finished?"Chrome browser test completed. Results synchronized to this page.":"Chrome is testing websites… "+(state.queue||[]).length+" queued.";
  }
  if(!finished)$("extensionProgress").textContent="Browser test is still active. Keep Chrome open; refresh later to view saved results.";
 }catch(e){$("extensionProgress").textContent="Browser test could not start: "+e.message;}
 finally{updateExtensionUi();}
}
if($("extensionRunAll"))$("extensionRunAll").onclick=()=>runInChrome(items);
if($("extensionRunSelected"))$("extensionRunSelected").onclick=()=>runInChrome(items.filter(x=>selected.has(x.id)));
if($("extensionStop"))$("extensionStop").onclick=async()=>{try{await extensionCommand("STOP_TEST");$("extensionProgress").textContent="Stop command sent to Chrome."; }catch(e){$("extensionProgress").textContent=e.message;}};
updateExtensionUi();
fill();fillDeleteCategory();if($("deleteCategory"))$("deleteCategory").onclick=deleteCategory;render()})();