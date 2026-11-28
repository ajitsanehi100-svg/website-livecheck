ZTSA LIVE ACCESS AUDITOR — CHROME EXTENSION EDITION
====================================================
INSTALL
1. Extract this ZIP.
2. Open Google Chrome -> chrome://extensions
3. Enable Developer mode.
4. Click Load unpacked and select the chrome-extension folder.
5. Click the extension icon to open the dashboard.
6. Enter the dashboard access key: ajit

FEATURES
- 266 preloaded website inventory entries across the supplied categories.
- Import CSV, TSV or TXT; add URLs manually.
- Live test all, selected or category URLs.
- Sequential background-tab testing; configurable 0–60 second tab lifetime.
- Desktop notifications, search/filter, selection and CSV export.
- Results: ACCESS ALLOWED, BLOCKED, UNCONFIRMED.

IMPORTANT RESULT LIMITATIONS
This is a best-effort browser page-text detector. It does not read Trend Micro policy decisions or gateway logs.
ACCESS ALLOWED means page content loaded and no configured block phrase was found; it does not guarantee every feature works.
BLOCKED means configured block-page text was detected.
UNCONFIRMED means the browser could not inspect enough content or encountered an error.
A login page, CAPTCHA, browser error or custom block page may require manual review.
To improve accuracy, add your organization's exact block-page wording to BLOCK_PATTERNS in background.js.
The suspicious/threat-intel category includes safe reserved example placeholders, not a live malicious URL feed. Import approved indicators from your threat-intelligence source; do not visit known malicious URLs unless authorized and safely sandboxed.

ACCESS KEY SECURITY
The current key is "ajit" in auth.js. This is a basic client-side access gate, not strong authentication. Anyone who can inspect or modify the extension files can discover or bypass it. Do not use it to protect sensitive data. Change it before distributing the extension.

ZERO-SECOND BEHAVIOR
The dashboard initializes the extension's tab lifetime to 0 seconds. The tab closes after a result is saved; if page inspection times out, the result is UNCONFIRMED and the tab then closes.
