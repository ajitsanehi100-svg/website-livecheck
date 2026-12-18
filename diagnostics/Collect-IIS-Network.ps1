[CmdletBinding()]
param(
  [string]$SqlServer = "",
  [int]$SqlPort = 1433,
  [string]$OutputDirectory = ".\AISecureCloud-IIS-Diagnostics"
)
$ErrorActionPreference = "Continue"
$start = Get-Date
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$summary = [ordered]@{
  capturedAt = (Get-Date).ToString("o")
  computer = $env:COMPUTERNAME
  os = (Get-CimInstance Win32_OperatingSystem | Select-Object -ExpandProperty Caption)
  timezone = (Get-TimeZone).Id
  sqlServer = $SqlServer
  sqlPort = $SqlPort
}
$summary | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 (Join-Path $OutputDirectory "host-summary.json")
try {
  Import-Module WebAdministration -ErrorAction Stop
  Get-Website | Select-Object Name,State,PhysicalPath,ApplicationPool,Bindings | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutputDirectory "iis-sites.csv")
  Get-ChildItem IIS:\AppPools | ForEach-Object {
    [pscustomobject]@{Name=$_.Name;State=$_.State;ManagedRuntimeVersion=$_.managedRuntimeVersion;PipelineMode=$_.managedPipelineMode;StartMode=$_.startMode}
  } | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutputDirectory "iis-app-pools.csv")
} catch { $_ | Out-String | Set-Content (Join-Path $OutputDirectory "iis-query-error.txt") }
if ($SqlServer) {
  try {
    Resolve-DnsName $SqlServer -ErrorAction Stop | Select-Object Name,Type,IPAddress,NameHost | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutputDirectory "sql-dns.csv")
  } catch { $_ | Out-String | Set-Content (Join-Path $OutputDirectory "sql-dns-error.txt") }
  try {
    Test-NetConnection -ComputerName $SqlServer -Port $SqlPort -InformationLevel Detailed |
      Select-Object ComputerName,RemoteAddress,RemotePort,NameResolutionSucceeded,TcpTestSucceeded,SourceAddress,InterfaceAlias |
      Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutputDirectory "sql-tcp-test.csv")
  } catch { $_ | Out-String | Set-Content (Join-Path $OutputDirectory "sql-tcp-error.txt") }
}
try {
  Get-NetTCPConnection -State Established -ErrorAction Stop |
    Group-Object RemoteAddress,RemotePort | Sort-Object Count -Descending |
    Select-Object -First 100 Name,Count | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutputDirectory "established-connections.csv")
} catch {}
$providers = @("WAS","W3SVC","IIS-W3SVC-WP",".NET Runtime","Application Error","Schannel","Service Control Manager")
$events = foreach ($provider in $providers) {
  try {
    Get-WinEvent -FilterHashtable @{LogName="Application";ProviderName=$provider;StartTime=(Get-Date).AddHours(-4)} -ErrorAction Stop |
      Select-Object TimeCreated,ProviderName,Id,LevelDisplayName,Message
  } catch {}
}
$events | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutputDirectory "application-events.csv")
$systemEvents = foreach ($provider in @("Schannel","Service Control Manager","Tcpip","Microsoft-Windows-WAS")) {
  try {
    Get-WinEvent -FilterHashtable @{LogName="System";ProviderName=$provider;StartTime=(Get-Date).AddHours(-4)} -ErrorAction Stop |
      Select-Object TimeCreated,ProviderName,Id,LevelDisplayName,Message
  } catch {}
}
$systemEvents | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutputDirectory "system-events.csv")
$counters = @(
  "\\Process(w3wp*)\\% Processor Time",
  "\\Process(w3wp*)\\Private Bytes",
  "\\Process(w3wp*)\\Thread Count",
  "\\Web Service(_Total)\\Current Connections",
  "\\ASP.NET\\Requests Queued"
)
foreach ($counter in $counters) {
  try {
    Get-Counter -Counter $counter -SampleInterval 2 -MaxSamples 3 -ErrorAction Stop |
      ForEach-Object {$_.CounterSamples | Select-Object Path,CookedValue,Timestamp} |
      Export-Csv -NoTypeInformation -Append -Encoding UTF8 (Join-Path $OutputDirectory "perf-counters.csv")
  } catch {}
}
Write-Host "Read-only collection completed: $((Resolve-Path $OutputDirectory).Path)"
Write-Host "Review and redact hostnames, IPs, user identifiers, paths and event/query details before uploading."
