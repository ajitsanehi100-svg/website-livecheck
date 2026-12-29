
let queue = [];
let running = false;
let activeTabId = null;
let activeItem = null;
let inspectTimer = null;
let resultSavedForActive = false;
let closeTimer = null;
let closingActiveTab = false;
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

async function saveResult(status, detail) {
  if (!activeItem || resultSavedForActive) return;
  resultSavedForActive = true;
  const data = await chrome.storage.local.get(["items"]);
  const items = data.items || [];
  const idx = items.findIndex(x => String(x.id) === String(activeItem.id));
  const updated = {...activeItem, status, detail, timestamp:new Date().toISOString()};
  if (idx >= 0) items[idx] = {...items[idx], ...updated};
  else items.push(updated); // Include manually entered URLs in the dashboard report.
  await chrome.storage.local.set({items});
  // Notify without delaying tab closure; the result is already persisted.
  void notify(updated, status, detail);
  // At 0 seconds, close as soon as the result has been saved.
  if (tabLifetimeMs === 0) {
    void closeActiveTabAndContinue();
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
    if (BLOCK_PATTERNS.some(rx => rx.test(txt))) {
      await saveResult("BLOCKED","Recognized web-filter/block-page text detected. Verify against your organization's ZTSA block page.");
    } else if ((page.body || "").trim().length > 30) {
      await saveResult("ACCESS ALLOWED","Page content loaded and no configured block-page phrase was detected. This is a best-effort result, not a gateway policy log.");
    } else {
      await saveResult("UNCONFIRMED","Page loaded without enough readable content to determine access.");
    }
  } catch(e) {
    await saveResult("UNCONFIRMED","Chrome could not inspect page content (browser error, DNS/TLS/network failure, CAPTCHA or restricted page). Not proof of a policy block.");
  }
}

async function closeActiveTabAndContinue() {
  // Alarm, timer and tab-removal callbacks can race; close/advance only once.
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
  resultSavedForActive = false;
  const url = /^https?:\/\//i.test(item.url) ? item.url : "https://" + item.url;
  try {
    const tab = await chrome.tabs.create({url, active:false});
    activeTabId = tab.id;
    // Inspect if the page has not completed within 18 seconds.
    inspectTimer = setTimeout(() => {
      if (activeTabId === tab.id && !resultSavedForActive) inspectActive();
    }, MAX_WAIT_MS);
    // Chrome alarms have a 30-second minimum. Use a precise timer for shorter
    // durations and retain the alarm as a service-worker suspension fallback.
    if (tabLifetimeMs > 0) {
      await chrome.alarms.create(CLOSE_ALARM, {delayInMinutes: Math.max(0.5, tabLifetimeMs / 60000)});
      if (tabLifetimeMs < 30000) {
        closeTimer = setTimeout(() => closeActiveTabAndContinue(), tabLifetimeMs);
      }
    }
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
      const s = await chrome.storage.local.get(["items","queue","running"]);
      sendResponse({items:s.items||[],queue:s.queue||[],running:!!s.running});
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

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({url:chrome.runtime.getURL("dashboard.html")});
});
