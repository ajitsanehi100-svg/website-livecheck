/* AISecureCloud SQL Server active-request snapshot
   Read-only query. Run during the application/WAF failure window.
   Requires appropriate DMV permissions (VIEW SERVER STATE; SQL Server 2022 may require VIEW SERVER PERFORMANCE STATE).
   Export results as CSV. Repeat every 5-10 seconds for 1-2 minutes during an incident.
*/
SELECT
    SYSDATETIMEOFFSET() AS capture_time,
    @@SERVERNAME AS sql_server,
    r.session_id,
    s.status AS session_status,
    r.status AS request_status,
    s.host_name,
    s.program_name,
    s.login_name,
    DB_NAME(r.database_id) AS database_name,
    r.command,
    r.wait_type,
    r.wait_time AS wait_time_ms,
    r.wait_resource,
    r.blocking_session_id,
    r.cpu_time AS cpu_time_ms,
    r.total_elapsed_time AS elapsed_time_ms,
    r.logical_reads,
    r.reads,
    r.writes,
    SUBSTRING(
        txt.text,
        (r.statement_start_offset / 2) + 1,
        (
            CASE WHEN r.statement_end_offset = -1
                 THEN DATALENGTH(txt.text)
                 ELSE r.statement_end_offset
            END - r.statement_start_offset
        ) / 2 + 1
    ) AS running_statement
FROM sys.dm_exec_requests AS r
JOIN sys.dm_exec_sessions AS s ON s.session_id = r.session_id
OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) AS txt
WHERE r.session_id <> @@SPID
ORDER BY r.total_elapsed_time DESC;

-- Current waiting tasks: helps identify the resource behind a wait.
SELECT
    SYSDATETIMEOFFSET() AS capture_time,
    wt.session_id,
    wt.wait_duration_ms,
    wt.wait_type,
    wt.wait_resource,
    wt.blocking_session_id
FROM sys.dm_os_waiting_tasks AS wt
WHERE wt.session_id IS NOT NULL
ORDER BY wt.wait_duration_ms DESC;
