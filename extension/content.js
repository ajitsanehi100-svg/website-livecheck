(() => {
  "use strict";
  // Bridges the hosted AISecure dashboard to the locally installed extension.
  const SITE_ORIGIN = "https://websitelive.aisecureclouds.com";
  const ALLOWED = new Set(["GET_STATE","SET_ITEMS","START_TEST","STOP_TEST","SET_TAB_DURATION","CLEAR_RESULTS","ADD_ITEMS","OPEN_DASHBOARD","START_DEVTOOLS_CAPTURE","GET_DEVTOOLS_CAPTURE","STOP_DEVTOOLS_CAPTURE"]);
  function announceReady() {
    window.postMessage({source:"ZTSA_EXTENSION",type:"READY",version:chrome.runtime.getManifest().version},SITE_ORIGIN);
  }
  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== SITE_ORIGIN) return;
    const data = event.data || {};
    if (data.source !== "ZTSA_WEBSITE" || !ALLOWED.has(data.type)) return;
    const message = {...data};
    delete message.source;
    chrome.runtime.sendMessage(message, response => {
      const runtimeError = chrome.runtime.lastError;
      window.postMessage({
        source:"ZTSA_EXTENSION",
        type:"COMMAND_RESULT",
        requestId:data.requestId,
        ok:!runtimeError && response?.ok !== false,
        error:runtimeError?.message || response?.error || "",
        ...(response && typeof response === "object" ? response : {})
      }, SITE_ORIGIN);
    });
  });
  announceReady();
  window.addEventListener("DOMContentLoaded", announceReady, {once:true});
})();