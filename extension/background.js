
let queue = [];
let running = false;
let activeTabId = null;
let activeItem = null;
let inspectTimer = null;
let resultSavedForActive = false;
let closeTimer = null;
let closingActiveTab = false;
let activeOpenedAt = null;
let activeLoadedAt = null;
chrome.storage.local.get(["tabLifetimeMs"]).then(v => { if (Number.isFinite(v.tabLifetimeMs)) tabLifetimeMs = Math.max(0, Math.min(60000, v.tabLifetimeMs)); });
const MAX_WAIT_MS = 18000;
let tabLifetimeMs = 10000;
const CLOSE_ALARM = "zt-close-active-test-tab";

const BLOCK_PATTERNS = [
  /website\s+(has\s+been\s+)?blocked/i,
  /access\s+to\s+this\s+(website|site|page)\s+(is\s+)?(blocked|denied|restricted)/i,
  /web\s+page\s+blocked/i, /url\s+blocked/i,
  /access\s+denied\s+by\s+(your\s+)?(organization|administrator|policy)/i,
  /blocked\s+by\s+(your\s+)?(organization|company|administrator|security\s+policy)/i,
  /this\s+site\s+is\s+blocked/i, /category\s+is\s+blocked/i,
  /trend\s+micro.{0,100}(blocked|denied)/i, /vision\s+one.{0,100}(blocked|denied)/i,
  /web\s+reputation.{0,80}(blocked|denied)/i, /ztsa.{0,80}(blocked|denied)/i,
  /internet\s+access\s+is\s+restricted/i, /you\s+are\s+not\s+authorized\s+to\s+access/i
];

async function notify(item, status, detail) {
  const title = status === "ACCESS ALLOWED" ? "ACCESS ALLOWED" :
                status === "BLOCKED" ? "WEBSITE BLOCKED" : "RESULT UNCONFIRMED";
  const message = `${item.name || item.url}\n${item.url}\n${detail || ""}`.slice(0,240);
  try {
    await chrome.notifications.create(`zt-${Date.now()}-${item.id}`, {
      type:"basic", iconUrl:"icon.png", title, message, priority:1
    });
  } catch(e) {
    try { await chrome.notifications.create("", {type:"basic", title, message, priority:1}); } catch(_) {}
  }
}

async function saveResult(status, detail, pageEvidence = {}) {
  if (!activeItem || resultSavedForActive) return;
  resultSavedForActive = true;
  const data = await chrome.storage.local.get(["items"]);
  const items = data.items || [];
  const idx = items.findIndex(x => String(x.id) === String(activeItem.id));
  const inspectedAt = new Date().toISOString();
  const updated = {...activeItem, status, detail, timestamp:inspectedAt, evidence:{
    title:pageEvidence.title||"Not available", finalUrl:pageEvidence.url||activeItem.url,
    pageTextLength:Number(pageEvidence.pageTextLength)||0, blockPhraseMatched:!!pageEvidence.blockPhraseMatched,
    openedAt:activeOpenedAt, loadedAt:activeLoadedAt, inspectedAt,
    httpStatus:"Not captured by DOM inspection", dnsMs:null, tcpMs:null, tlsMs:null,
    tlsStatus:"Use Developer Mode network capture",
    policyVerdict:"Best-effort page-text detection; verify against gateway/proxy logs",
    closeAfterSeconds:tabLifetimeMs/1000
  }};
  if (idx >= 0) items[idx] = {...items[idx], ...updated};
  else items.push(updated); // Include manually entered URLs in the dashboard report.
  await chrome.storage.local.set({items});
  // Notify without delaying tab closure; the result is already persisted.
  void notify(updated, status, detail);
  // At 0 seconds, close as soon as the result has been saved.
  if (tabLifetimeMs === 0) {
    void closeActiveTabAndContinue();
  } else {
    closeTimer = setTimeout(() => void closeActiveTabAndContinue(), tabLifetimeMs);
    // Durable fallback if Chrome suspends the extension service worker.
    void chrome.alarms.create(CLOSE_ALARM, {delayInMinutes:1});
  }
}

async function inspectActive() {
  if (!activeTabId || !activeItem || resultSavedForActive) return;
  try {
    const out = await chrome.scripting.executeScript({
      target:{tabId:activeTabId},
      func:() => ({
        title:document.title || "",
        body:document.body ? (document.body.innerText || document.body.textContent || "") : "",
        url:location.href
      })
    });
    const page = out && out[0] ? out[0].result : null;
    if (!page) throw new Error("No readable page");
    const txt = ((page.title || "") + "\n" + (page.body || "")).slice(0,70000);
    const matched = BLOCK_PATTERNS.some(rx => rx.test(txt));
    const evidence = {title:page.title||"",url:page.url||activeItem.url,pageTextLength:(page.body||"").trim().length,blockPhraseMatched:matched};
    if (matched) {
      await saveResult("BLOCKED","Recognized web-filter/block-page text detected. Verify against your organization's ZTSA block page.",evidence);
    } else if ((page.body || "").trim().length > 30) {
      await saveResult("ACCESS ALLOWED","Page content loaded and no configured block-page phrase was detected. This is a best-effort result, not a gateway policy log.",evidence);
    } else {
      await saveResult("UNCONFIRMED","Page loaded without enough readable content to determine access.",evidence);
    }
  } catch(e) {
    await saveResult("UNCONFIRMED","Chrome could not inspect page content (browser error, DNS/TLS/network failure, CAPTCHA or restricted page). Not proof of a policy block.",{title:"Not available",url:activeItem?.url,pageTextLength:0,blockPhraseMatched:false});
  }
}

async function closeActiveTabAndContinue() {
  // Alarm, timeout and tab-removal callbacks can race; advance the queue once.
  if (closingActiveTab) return;
  closingActiveTab = true;
  const tabId = activeTabId;
  if (inspectTimer) clearTimeout(inspectTimer);
  inspectTimer = null;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  await chrome.alarms.clear(CLOSE_ALARM);
  activeTabId = null;
  activeItem = null;
  resultSavedForActive = false;
  if (tabId !== null) {
    try { await chrome.tabs.remove(tabId); } catch(e) {}
  }
  closingActiveTab = false;
  if (running) setTimeout(testNext, 500);
}

async function testNext() {
  if (!running || activeTabId !== null) return;
  const item = queue.shift();
  await chrome.storage.local.set({queue, running});
  if (!item) {
    running = false;
    await chrome.storage.local.set({running:false, queue:[]});
    try { chrome.runtime.sendMessage({type:"QUEUE_FINISHED"}); } catch(e) {}
    return;
  }
  activeItem = item;
  activeOpenedAt = new Date().toISOString();
  // Publish an immediate TESTING state so the website table reflects the active URL.
  const liveState = await chrome.storage.local.get(["items"]);
  const liveItems = liveState.items || [];
  const liveIndex = liveItems.findIndex(x => String(x.id) === String(item.id));
  const testingItem = {...item, status:"TESTING", detail:"Opening website in background tab; waiting for page load and inspection.", timestamp:activeOpenedAt};
  if (liveIndex >= 0) liveItems[liveIndex] = {...liveItems[liveIndex], ...testingItem};
  else liveItems.push(testingItem);
  await chrome.storage.local.set({items:liveItems});
  activeLoadedAt = null;
  resultSavedForActive = false;
  const url = /^https?:\/\//i.test(item.url) ? item.url : "https://" + item.url;
  try {
    const tab = await chrome.tabs.create({url, active:false});
    activeTabId = tab.id;
    // Inspect if the page has not completed within 18 seconds.
    inspectTimer = setTimeout(() => {
      if (activeTabId === tab.id && !resultSavedForActive) inspectActive();
    }, MAX_WAIT_MS);
    // The configured tab lifetime starts after result capture, not at navigation start.
  } catch(e) {
    await saveResult("UNCONFIRMED","Chrome could not open this website.");
    // No tab was opened; move on after the selected interval.
    if (tabLifetimeMs > 0) closeTimer = setTimeout(() => closeActiveTabAndContinue(), tabLifetimeMs);
    else await closeActiveTabAndContinue();
  }
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === CLOSE_ALARM && activeTabId !== null) closeActiveTabAndContinue();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === activeTabId && changeInfo.status === "complete" && !resultSavedForActive) {
    activeLoadedAt = new Date().toISOString();
    setTimeout(() => {
      if (activeTabId === tabId && !resultSavedForActive) inspectActive();
    }, 2200);
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  if (tabId === activeTabId && activeItem) {
    // If the user closes the test tab manually, record an unconfirmed result if needed,
    // then continue without waiting for the one-minute timer.
    (async()=>{
      if (!resultSavedForActive) await saveResult("UNCONFIRMED","Test tab was closed manually before the result was captured.");
      if (inspectTimer) clearTimeout(inspectTimer);
      inspectTimer = null;
      await chrome.alarms.clear(CLOSE_ALARM);
      if (closeTimer) clearTimeout(closeTimer);
      closeTimer = null;
      activeTabId = null;
      activeItem = null;
      resultSavedForActive = false;
      if (running) setTimeout(testNext, 500);
    })();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async()=>{
    if (msg.type === "SET_TAB_DURATION") {
      tabLifetimeMs = Math.max(0, Math.min(60000, Number(msg.seconds) * 1000 || 0));
      await chrome.storage.local.set({tabLifetimeMs});
      sendResponse({ok:true,seconds:tabLifetimeMs/1000});
    } else if (msg.type === "START_TEST") {
      if (running || activeTabId !== null) { sendResponse({ok:false,error:"A live test is already running."}); return; }
      queue = msg.items || [];
      running = true;
      await chrome.storage.local.set({queue,running:true});
      sendResponse({ok:true,total:queue.length});
      testNext();
    } else if (msg.type === "STOP_TEST") {
      running = false;
      queue = [];
      await chrome.storage.local.set({queue:[],running:false});
      // The active test tab follows the selected close-after-result duration.
      sendResponse({ok:true});
    } else if (msg.type === "GET_STATE") {
      const s = await chrome.storage.local.get(["items","queue","running","tabLifetimeMs"]);
      sendResponse({items:s.items||[],queue:s.queue||[],running:!!s.running,activeUrl:activeItem?.url||null,tabLifetimeMs:Number.isFinite(s.tabLifetimeMs)?s.tabLifetimeMs:tabLifetimeMs});
    } else if (msg.type === "SET_ITEMS") {
      await chrome.storage.local.set({items:msg.items||[]});
      sendResponse({ok:true});
    } else if (msg.type === "ADD_ITEMS") {
      const s = await chrome.storage.local.get(["items"]);
      const old=s.items||[], map=new Map(old.map(x=>[x.url.toLowerCase(),x]));
      for (const x of (msg.items||[])) {
        const key=x.url.toLowerCase();
        if (!map.has(key)) map.set(key,x);
      }
      const merged=[...map.values()];
      await chrome.storage.local.set({items:merged});
      sendResponse({ok:true,count:merged.length});
    } else if (msg.type === "CLEAR_RESULTS") {
      const s=await chrome.storage.local.get(["items"]);
      const items=(s.items||[]).map(x=>({...x,status:"NOT TESTED",detail:"Not tested yet",timestamp:""}));
      await chrome.storage.local.set({items});
      sendResponse({ok:true});
    }
  })();
  return true;
});

// The toolbar icon is status-only: never open a dashboard or popup.
chrome.action.onClicked.addListener(async () => {
  const state = await chrome.storage.local.get(["running","queue","items"]);
  const isRunning = !!state.running;
  const remaining = (state.queue || []).length;
  await chrome.action.setBadgeText({text:isRunning ? "RUN" : "IDLE"});
  await chrome.action.setBadgeBackgroundColor({color:isRunning ? "#16803c" : "#64748b"});
  await chrome.notifications.create("aisecure-extension-status", {
    type:"basic",
    iconUrl:"icon.png",
    title:"AISecure Website Auditor",
    message:isRunning
      ? "Background testing is running. " + remaining + " URL(s) remain in the queue. Results are saved locally."
      : "Background engine is ready. Add URLs and start a test from the AISecure website. No dashboard will open.",
    priority:0
  });
});


// ---------------------------------------------------------------------------
// Developer Mode: local Chrome DevTools Protocol network capture.
// Runs only in the user's Chrome extension, against an explicitly supplied URL.
// No network data is sent to AISecureCloud or any cloud API.
// ---------------------------------------------------------------------------
const devCaptures = new Map();
const DEV_MAX_REQUESTS = 500;
const DEV_CAPTURE_LIMIT_MS = 45000;
const DEV_SETTLE_AFTER_LOAD_MS = 7000;

function devSafeUrl(raw) {
  const u = new URL(raw);
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Only HTTP/HTTPS URLs are supported.");
  if (u.username || u.password) throw new Error("URLs containing embedded credentials are not supported.");
  return u.href;
}
function devRedactUrl(raw) { try { const u=new URL(raw); const secret=/^(token|access_token|id_token|refresh_token|password|passwd|secret|api[_-]?key|auth|code|session|sig|signature)$/i; for(const k of [...u.searchParams.keys()]) if(secret.test(k)) u.searchParams.set(k,"[REDACTED]"); return u.href; } catch (_) { return raw; } }
function devSanitizeHeaders(headers) {
  const secret = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token)$/i;
  return Object.entries(headers || {}).filter(([k]) => !secret.test(k)).map(([name,value]) => ({name, value:String(value).slice(0,2000)}));
}
function devTiming(t) {
  if (!t) return {};
  const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b>=0&&b>=a?Math.round((b-a)*100)/100:null;
  return {
    dnsMs:delta(t.dnsStart,t.dnsEnd),
    connectMs:delta(t.connectStart,t.connectEnd),
    tlsMs:delta(t.sslStart,t.sslEnd),
    sendMs:delta(t.sendStart,t.sendEnd),
    waitMs:delta(t.sendEnd,t.receiveHeadersEnd),
    receiveMs:delta(t.receiveHeadersEnd,t.receiveHeadersEnd + Math.max(0,(t.receiveHeadersEnd||0)-(t.receiveHeadersEnd||0))),
    proxyMs:delta(t.proxyStart,t.proxyEnd),
    requestTime:t.requestTime ?? null
  };
}
function devSnapshot(c) {
  return {
    captureId:c.id, status:c.status, url:devRedactUrl(c.url), startedAt:c.startedAt,
    completedAt:c.completedAt || null, error:c.error || null,
    requestCount:c.entries.length, tabId:c.tabId,
    security:c.security || null,
    entries:c.entries.map(e=>({...e,request:{...e.request,url:devRedactUrl(e.request?.url||""),headers:devSanitizeHeaders(e.request?.headers)},response:e.response?{...e.response,url:devRedactUrl(e.response.url||""),headers:devSanitizeHeaders(e.response.headers)}:null}))
  };
}
async function devFinish(c, error) {
  if (!c || c.status !== "capturing") return;
  c.status = error ? "error" : "completed";
  c.error = error || null;
  c.completedAt = new Date().toISOString();
  if (c.settleTimer) clearTimeout(c.settleTimer);
  if (c.hardTimer) clearTimeout(c.hardTimer);
  try { await chrome.debugger.detach({tabId:c.tabId}); } catch (_) {}
}
chrome.debugger.onEvent.addListener((source, method, params) => {
  const c=[...devCaptures.values()].find(x=>x.tabId===source.tabId && x.status==="capturing");
  if (!c) return;
  if (method === "Network.requestWillBeSent") {
    if (params.redirectResponse) {
      const prior=c.byRequestId.get(params.requestId);
      if (prior) {
        prior.response={status:params.redirectResponse.status,statusText:params.redirectResponse.statusText,mimeType:params.redirectResponse.mimeType,headers:params.redirectResponse.headers,protocol:params.redirectResponse.protocol,fromDiskCache:params.redirectResponse.fromDiskCache||false,securityDetails:params.redirectResponse.securityDetails||null};
        prior.redirected=true;
      }
    }
    if (c.entries.length >= DEV_MAX_REQUESTS) return;
    const entry={requestId:params.requestId,startedAt:params.timestamp,wallTime:params.wallTime||null,type:params.type||"Other",initiator:params.initiator?.type||null,request:{url:params.request.url,method:params.request.method,headers:params.request.headers||{},postDataPresent:!!params.request.hasPostData},response:null,finished:false,failed:null,redirected:false};
    c.entries.push(entry); c.byRequestId.set(params.requestId,entry);
  } else if (method === "Network.responseReceived") {
    const e=c.byRequestId.get(params.requestId); if (!e) return;
    const r=params.response||{};
    e.response={url:r.url,status:r.status,statusText:r.statusText,mimeType:r.mimeType,headers:r.headers||{},protocol:r.protocol||null,remoteIPAddress:r.remoteIPAddress||null,remotePort:r.remotePort||null,fromDiskCache:!!r.fromDiskCache,fromServiceWorker:!!r.fromServiceWorker,encodedDataLength:r.encodedDataLength??null,securityDetails:r.securityDetails?{protocol:r.securityDetails.protocol,cipher:r.securityDetails.cipher,subjectName:r.securityDetails.subjectName,issuer:r.securityDetails.issuer,validFrom:r.securityDetails.validFrom,validTo:r.securityDetails.validTo}:null,timing:devTiming(r.timing)};
  } else if (method === "Network.loadingFinished") {
    const e=c.byRequestId.get(params.requestId); if(e){e.finished=true;e.encodedDataLength=params.encodedDataLength??null;}
  } else if (method === "Network.loadingFailed") {
    const e=c.byRequestId.get(params.requestId); if(e){e.failed={errorText:params.errorText||"Unknown",canceled:!!params.canceled,blockedReason:params.blockedReason||null};}
  } else if (method === "Security.visibleSecurityStateChanged") {
    c.security=params.visibleSecurityState||null;
  } else if (method === "Page.loadEventFired") {
    if (c.settleTimer) clearTimeout(c.settleTimer);
    c.settleTimer=setTimeout(()=>void devFinish(c),DEV_SETTLE_AFTER_LOAD_MS);
  }
});
chrome.tabs.onRemoved.addListener(tabId=>{
  for(const c of devCaptures.values()) if(c.tabId===tabId && c.status==="capturing") void devFinish(c,"Test tab was closed before capture completed.");
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!["START_DEVTOOLS_CAPTURE","GET_DEVTOOLS_CAPTURE","STOP_DEVTOOLS_CAPTURE"].includes(msg?.type)) return;
  (async()=>{
    try {
      if (msg.type === "START_DEVTOOLS_CAPTURE") {
        const safeUrl=devSafeUrl(msg.url||"");
        const id="net-"+Date.now()+"-"+Math.random().toString(36).slice(2,8);
        const tab=await chrome.tabs.create({url:"about:blank",active:false});
        const c={id,url:safeUrl,tabId:tab.id,status:"capturing",startedAt:new Date().toISOString(),completedAt:null,error:null,entries:[],byRequestId:new Map(),security:null,settleTimer:null,hardTimer:null};
        devCaptures.set(id,c);
        try {
          await chrome.debugger.attach({tabId:tab.id},"1.3");
          await chrome.debugger.sendCommand({tabId:tab.id},"Network.enable",{maxTotalBufferSize:1048576,maxResourceBufferSize:262144});
          await chrome.debugger.sendCommand({tabId:tab.id},"Page.enable");
          await chrome.debugger.sendCommand({tabId:tab.id},"Security.enable");
          c.hardTimer=setTimeout(()=>void devFinish(c,"Capture reached the 45-second limit."),DEV_CAPTURE_LIMIT_MS);
          await chrome.debugger.sendCommand({tabId:tab.id},"Page.navigate",{url:safeUrl});
          sendResponse({ok:true,captureId:id,status:c.status});
        } catch(e) {
          await devFinish(c,e.message||String(e));
          sendResponse({ok:false,error:"Chrome DevTools capture could not start: "+(e.message||String(e))});
        }
      } else {
        const c=devCaptures.get(msg.captureId);
        if(!c){sendResponse({ok:false,error:"Capture not found or Chrome restarted. Start a new capture."});return;}
        if(msg.type==="STOP_DEVTOOLS_CAPTURE") await devFinish(c,"Capture stopped by user.");
        sendResponse({ok:true,data:devSnapshot(c)});
      }
    } catch(e) { sendResponse({ok:false,error:e.message||String(e)}); }
  })();
  return true;
});
