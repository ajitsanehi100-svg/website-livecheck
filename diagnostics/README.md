# AISecureCloud deep diagnostics — read-only collectors

## Purpose
Collect timestamped evidence from the IIS host and SQL Server during an authorized incident. The browser-based diagnostic page analyzes WAF CSV, IIS W3C logs, SQL DMV CSV and application/event exports locally. Uploaded files are not sent to AISecureCloud by the static page.

## IIS / network collector
Run PowerShell as an administrator on the IIS server:

```powershell
Set-ExecutionPolicy -Scope Process RemoteSigned
.\Collect-IIS-Network.ps1 -SqlServer "YOUR-SQL-FQDN" -SqlPort 1433
```

The collector records IIS site/app-pool state, SQL DNS/TCP reachability, established connection summaries, selected Windows events and best-effort performance counters. It does not change IIS, terminate processes, change firewall rules or modify SQL.

## SQL snapshot
Run `SQL-Active-Requests.sql` in SSMS against the SQL Server during the same incident window. Export both result sets to CSV. Repeat every 5–10 seconds for 1–2 minutes. One DMV snapshot is not enough to prove sustained blocking, latch contention or storage pressure.

## WAF and IIS evidence
Export the WAF request records with timestamps, response code, upstream host, duration, first-byte timing and response flags. Include the IIS W3C `#Fields:` line and the same UTC time window. Confirm timezone offsets before correlation.

## Upload and privacy
Open `deep-diagnostics.html`, select the WAF, IIS, SQL and optional application/event files, then click Analyze. Analysis runs in the browser. Before exporting/sharing results, redact access tokens, cookies, query-string secrets, customer identifiers, personal data, database names if sensitive, SQL literals and internal host/IP details as required by your organization's policy.

## Interpretation rules
- WAF 504 + stream idle timeout + no first upstream byte means the gateway did not receive response data before its timeout. It does not alone prove SQL is the cause.
- WAF 503 upstream reset/termination means the upstream connection ended before response headers/data; check IIS worker recycling, application crashes, backend health and network resets.
- IIS `time-taken` is milliseconds. A value of 504 is 504 ms, not HTTP 504.
- IIS `sc-win32-status` 64/995 may reflect disconnected clients or aborted I/O; do not interpret alone as an application root cause.
- SQL `LCK_M_*` waits and blocking IDs require blocker/transaction analysis.
- `PAGEIOLATCH_*` are page I/O waits; `PAGELATCH_*` are in-memory latch waits.
- `CXPACKET` / `CXCONSUMER` alone do not establish a fault.
- For exact request-level correlation, retain timestamp, URI/route and a common request/correlation ID across WAF, IIS and application logs.

## Critical deployment limitation
A public Cloudflare Pages/Worker service cannot directly inspect a private IIS server or SQL instance behind your corporate firewall. Do not expose SQL or RDP to the internet. A future private, outbound-only authenticated agent can send approved sanitized telemetry to a secured ingestion API; it must be separately reviewed, authenticated, rate-limited and tenant-isolated before production use.
