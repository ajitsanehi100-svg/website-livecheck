(() => {
  "use strict";
  const VALID_KEY = "ajit";

  function initializeKeyGate() {
    const gate = document.getElementById("keyGate");
    const app = document.getElementById("appMain");
    const input = document.getElementById("accessKey");
    const button = document.getElementById("unlockBtn");
    const message = document.getElementById("keyError");

    if (!gate || !app || !input || !button || !message) {
      console.error("ZTSA Auditor: login elements are missing.");
      return;
    }

    function unlock() {
      const value = String(input.value || "").trim().toLowerCase();

      if (value === VALID_KEY) {
        message.textContent = "";
        gate.style.display = "none";
        gate.setAttribute("aria-hidden", "true");
        app.hidden = false;
        input.value = "";
      } else {
        message.textContent = "Invalid access key. Please try again.";
        input.setAttribute("aria-invalid", "true");
        input.value = "";
        input.focus();
      }
    }

    button.addEventListener("click", unlock);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        unlock();
      }
    });
    input.addEventListener("input", () => {
      message.textContent = "";
      input.removeAttribute("aria-invalid");
    });

    input.focus();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeKeyGate, { once: true });
  } else {
    initializeKeyGate();
  }
})();
