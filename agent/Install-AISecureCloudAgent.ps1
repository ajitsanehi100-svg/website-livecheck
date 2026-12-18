[CmdletBinding()]
param([switch]$Install,[switch]$RunOnce)
$ErrorActionPreference="Stop"
$ApiBase="https://websitelive.aisecureclouds.com"
$Root=Join-Path $env:ProgramData "AISecureCloudAgent"
$Config=Join-Path $Root "agent.dat"
Add-Type -AssemblyName System.Security
function Save-Config($Value){
 $plain=[Text.Encoding]::UTF8.GetBytes(($Value|ConvertTo-Json -Compress))
 $cipher=[Security.Cryptography.ProtectedData]::Protect($plain,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine)
 [IO.File]::WriteAllBytes($Config,$cipher)
 & icacls $Config /inheritance:r /grant:r "SYSTEM:(F)" "BUILTIN\Administrators:(F)" | Out-Null
}
function Load-Config{
 $cipher=[IO.File]::ReadAllBytes($Config)
 $plain=[Security.Cryptography.ProtectedData]::Unprotect($cipher,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine)
 [Text.Encoding]::UTF8.GetString($plain)|ConvertFrom-Json
}
function Enroll{
 $name=Read-Host "Agent name (e.g. IIS-PROD-01)"
 $enrollment=Read-Host "Cloudflare AGENT_ENROLLMENT_SECRET"
 $sql=Read-Host "SQL Server FQDN (blank if not monitored)"
 $body=@{agentName=$name}|ConvertTo-Json
 $result=Invoke-RestMethod -Method Post -Uri "$ApiBase/api/monitor/enroll" -Headers @{Authorization="Bearer $enrollment"} -ContentType "application/json" -Body $body
 Save-Config @{agentId=$result.agentId;agentToken=$result.agentToken;sqlServer=$sql}
 Write-Host "Enrollment complete. Agent token stored using Windows DPAPI."
}
function Get-SqlHealth($Server){
 if(!$Server){return @{sqlReachable=$null}}
 $cn=New-Object System.Data.SqlClient.SqlConnection
 $cn.ConnectionString="Server=$Server;Database=master;Integrated Security=True;Encrypt=True;TrustServerCertificate=False;Connect Timeout=4;Application Name=AISecureCloud-Monitor"
 $sw=[Diagnostics.Stopwatch]::StartNew()
 try{
  $cn.Open();$sw.Stop();$cmd=$cn.CreateCommand();$cmd.CommandTimeout=5
  $cmd.CommandText="SELECT SUM(CASE WHEN status='running' THEN 1 ELSE 0 END) running_requests,SUM(CASE WHEN blocking_session_id<>0 THEN 1 ELSE 0 END) blocked_requests,SUM(CASE WHEN total_elapsed_time>=30000 THEN 1 ELSE 0 END) long_requests,SUM(CASE WHEN wait_type LIKE 'PAGEIOLATCH%' THEN 1 ELSE 0 END) page_io_waits,SUM(CASE WHEN wait_type LIKE 'PAGELATCH%' THEN 1 ELSE 0 END) page_latch_waits,SUM(CASE WHEN wait_type LIKE 'LCK_M_%' THEN 1 ELSE 0 END) lock_waits FROM sys.dm_exec_requests WHERE session_id<>@@SPID"
  $rd=$cmd.ExecuteReader();$v=@{}
  if($rd.Read()){for($i=0;$i -lt $rd.FieldCount;$i++){$v[$rd.GetName($i)]=if($rd.IsDBNull($i)){0}else{[int]$rd.GetValue($i)}}}
  $rd.Close()
  return @{sqlReachable=$true;sqlRoundTripMs=[int]$sw.ElapsedMilliseconds;sqlRunningRequests=$v.running_requests;sqlBlockedRequests=$v.blocked_requests;sqlLongRequests=$v.long_requests;sqlPageIoWaits=$v.page_io_waits;sqlPageLatchWaits=$v.page_latch_waits;sqlLockWaits=$v.lock_waits}
 }catch{return @{sqlReachable=$false;sqlRoundTripMs=[int]$sw.ElapsedMilliseconds}}finally{$cn.Dispose()}
}
function Send-Heartbeat($Cfg){
 $os=Get-CimInstance Win32_OperatingSystem
 $cpu=(Get-CimInstance Win32_Processor|Measure-Object LoadPercentage -Average).Average
 $mem=if($os.TotalVisibleMemorySize){[math]::Round(100*(1-$os.FreePhysicalMemory/$os.TotalVisibleMemorySize),1)}else{0}
 $disks=Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3"
 $disk=if($disks){[math]::Round(($disks|ForEach-Object{100*$_.FreeSpace/$_.Size}|Measure-Object -Average).Average,1)}else{0}
 $sites=@();$pools=@()
 try{Import-Module WebAdministration;$sites=@(Get-Website);$pools=@(Get-ChildItem IIS:\AppPools)}catch{}
 $w3svc=Get-Service W3SVC -ErrorAction SilentlyContinue
 $payload=@{capturedAt=(Get-Date).ToUniversalTime().ToString("o");host=$env:COMPUTERNAME;os=$os.Caption;uptimeSeconds=[int]((Get-Date)-$os.LastBootUpTime).TotalSeconds;cpuLoadPercent=[math]::Round([double]$cpu,1);memoryUsedPercent=$mem;diskFreePercent=$disk;iisSitesStarted=@($sites|Where-Object{$_.State -eq "Started"}).Count;iisSitesStopped=@($sites|Where-Object{$_.State -ne "Started"}).Count;appPoolsStarted=@($pools|Where-Object{$_.State -eq "Started"}).Count;appPoolsStopped=@($pools|Where-Object{$_.State -ne "Started"}).Count;httpServiceState=[string]$w3svc.Status}
 $payload+=Get-SqlHealth $Cfg.sqlServer
 $json=$payload|ConvertTo-Json -Compress
 Invoke-RestMethod -Method Post -Uri "$ApiBase/api/monitor/heartbeat" -Headers @{Authorization="Bearer $($Cfg.agentToken)"} -ContentType "application/json" -Body $json -TimeoutSec 15|Out-Null
}
if($Install){
 New-Item -ItemType Directory -Path $Root -Force|Out-Null
 if(!(Test-Path $Config)){Enroll}
 $scriptPath=$MyInvocation.MyCommand.Path
 if(!$scriptPath){throw "Save this file as Install-AISecureCloudAgent.ps1 before installing."}
 $arguments='-NoProfile -ExecutionPolicy RemoteSigned -File "'+$scriptPath+'" -RunOnce'
 $action=New-ScheduledTaskAction -Execute "PowerShell.exe" -Argument $arguments
 $trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
 $principal=New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
 Register-ScheduledTask -TaskName "AISecureCloud Private Monitor" -Action $action -Trigger $trigger -Principal $principal -Description "Outbound-only sanitized IIS and SQL health telemetry" -Force|Out-Null
 Start-ScheduledTask -TaskName "AISecureCloud Private Monitor"
 Write-Host "Installed. Scheduled heartbeat interval: 1 minute."
 exit
}
try{$cfg=Load-Config;Send-Heartbeat $cfg;if($RunOnce){Write-Output "Heartbeat sent."}}catch{Write-Error $_;exit 1}
