# AISecureCloud private monitoring agent

## Architecture
The Windows host sends outbound HTTPS telemetry to Cloudflare Pages Functions. No inbound firewall rule, public SQL listener, RDP exposure, tunnel or port-forward is required. SQL is queried from the Windows host using Windows Integrated Authentication and TLS.

## Cloudflare Pages setup (required)
1. Create a Cloudflare D1 database named aisecure-monitor.
2. In Cloudflare Pages > website-livecheck project > Settings > Functions > D1 database bindings, bind the database as DB.
3. Apply migrations/0001_private_monitor.sql to that D1 database using the Cloudflare D1 console or Wrangler.
4. Add encrypted Pages project secrets:
   - AGENT_ENROLLMENT_SECRET: long random secret used only for enrolling agents.
   - MONITOR_ADMIN_SECRET: a different long random secret used by the dashboard.
5. Deploy the Pages project. Confirm /api/monitor/agents returns HTTP 401 without authorization, not 404 or 500.

Do not reuse the existing client-side website access key. It is visible in static JavaScript and is not secure API authentication.

## Windows installation
On an authorized IIS server, save agent/Install-AISecureCloudAgent.ps1 and run elevated PowerShell:

    Set-ExecutionPolicy -Scope Process RemoteSigned
    .\Install-AISecureCloudAgent.ps1 -Install

Enter a unique agent name, enrollment secret and optional SQL Server FQDN. The agent token is encrypted with Windows DPAPI LocalMachine and the config file is ACL restricted to SYSTEM and local Administrators. A scheduled task runs as SYSTEM once per minute.

## SQL permissions
The task running as SYSTEM normally authenticates to remote SQL Server as the computer account (DOMAIN\SERVER$). Grant that identity only the DMV visibility permission required by your SQL Server version (VIEW SERVER STATE; SQL Server 2022+ may require VIEW SERVER PERFORMANCE STATE). Do not grant sysadmin. Ensure TCP connectivity from the IIS host to the SQL listener is already permitted by your internal network policy.

## Telemetry
The agent sends host name, OS caption, uptime, CPU/memory/disk summary, IIS site/app-pool counts, W3SVC state, SQL reachability/round-trip and aggregate active-request/wait counts. It does not send SQL text, query parameters, result rows, user names, request URLs, client IPs or event log messages.

The dashboard marks an agent ONLINE when the last heartbeat is within 2 minutes. The API limits heartbeat frequency to one per 20 seconds and request size to 16 KB.

## Security and operations
- Use HTTPS only. Restrict enrollment secret distribution and rotate it after initial enrollment.
- Keep monitor admin secret separate; it is entered only on the admin page and kept in page memory.
- Restrict D1 and Pages project access to administrators.
- Revoke an agent by setting its revoked field to 1 in D1. Re-enroll it to rotate its token.
- This first version is a health telemetry agent, not a remote command runner. It cannot execute commands, restart services, change IIS, kill SQL sessions or change firewall rules.
- Review the Windows task identity and SQL permissions with infrastructure owners before production use.
