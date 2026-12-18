# AISecureCloud Developer Mode — Network Inspector

## Purpose
Developer Mode adds a local Chrome DevTools Protocol (CDP) network capture to the existing URL Troubleshooting page. It is not a cloud agent and does not require Cloudflare D1, enrollment secrets, or a Windows service.

## Install / update
1. Download the latest Chrome extension package from the AISecureCloud project release or extension download page.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** in the top-right.
4. If installing an unpacked build, choose **Load unpacked** and select the `extension` folder. If updating an existing unpacked install, use **Reload** on the extension card.
5. Open or refresh `https://websitelive.aisecureclouds.com/troubleshoot.html`.

## Run a network capture
1. Enter the target URL and click **Run diagnostics**.
2. In **Developer Mode · Chrome Network Inspector**, click **Run Developer Network Test**.
3. Chrome opens a background test tab and attaches the extension debugger to that tab. Chrome may show a debugger-attached indicator; this is expected while capture is active.
4. The inspector collects up to 500 requests and captures for up to 45 seconds, then detaches automatically. It waits several seconds after the page load event to include follow-up requests.
5. Review request type, method, HTTP status, URL, DNS lookup, TCP connection, TLS handshake, redirect, failure/block reason, remote IP and TLS certificate summary.
6. Export HAR or JSON when required.

## Privacy and security
- Capture runs inside the local Chrome extension. No captured network data is sent to Cloudflare or the AISecureCloud website.
- The extension requires the Chrome `debugger` permission. Chrome displays a high-privilege permission warning because CDP can inspect browser traffic. Install only a trusted, organization-approved build.
- The extension does not capture request or response bodies.
- Cookie, Set-Cookie, Authorization, Proxy-Authorization and common API-token headers are excluded from exported snapshots.
- Common secret query parameters are redacted in displayed/exported URLs. Review HAR/JSON files before sharing; URL paths and non-sensitive query values may still contain internal information.
- The capture is in-memory. Closing Chrome or restarting the extension may discard the capture.

## Interpretation notes
- DNS and connection timings may show unavailable values when Chrome reuses a cached connection, uses a proxy, or the browser does not expose a timing phase.
- TLS timing and certificate metadata are available for HTTPS connections when Chrome reports them. HTTP URLs have no TLS handshake.
- A blocked request may appear as a Chrome network error with a blocked reason, but a network failure alone does not prove a ZTSA policy block. Correlate with the proxy/ZTSA logs.
- HAR export is a sanitized HAR 1.2 representation. Bodies and sensitive authentication headers are intentionally omitted.
- This feature measures the user's local Chrome/network path. It does not diagnose private SQL Server or IIS application internals; use the separate read-only infrastructure diagnostics for those.
