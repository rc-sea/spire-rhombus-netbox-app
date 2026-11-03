#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Install or upgrade the Spire bridge collector as a Windows service (NSSM).

.DESCRIPTION
  Run from the unpacked release zip, in an elevated PowerShell:

      Set-ExecutionPolicy -Scope Process Bypass
      .\install.ps1

  What it does:
    - copies app\ and node\ to $InstallDir (default C:\Program Files\SpireBridge)
    - creates $DataDir (default C:\ProgramData\SpireBridge) with collector.env, secrets\, data\, logs\
    - locks secrets\ to Administrators + SYSTEM + the service account (read-only)
    - registers the service with NSSM: delayed auto-start, runs as LocalService,
      restarts on crash, Ctrl+C for clean stop, stdout/stderr to logs\ with rotation
    - starts the service if both secret files exist

  Re-running upgrades the app in place and keeps collector.env, secrets and the spool.
  Needs NSSM (https://nssm.cc, or `winget install NSSM.NSSM`) on the PATH, next to this
  script, or passed with -NssmPath.
#>
[CmdletBinding()]
param(
  [string]$InstallDir = "$env:ProgramFiles\SpireBridge",
  [string]$DataDir = "$env:ProgramData\SpireBridge",
  [string]$ServiceName = 'SpireBridgeCollector',
  [string]$ServiceAccount = 'NT AUTHORITY\LocalService',
  [string]$NssmPath,
  [switch]$NoStart
)

$ErrorActionPreference = 'Stop'
if (Get-Variable PSNativeCommandArgumentPassing -ErrorAction SilentlyContinue) {
  $PSNativeCommandArgumentPassing = 'Standard'
}

function Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

$pkg = $PSScriptRoot

# --- locate nssm -----------------------------------------------------------
if (-not $NssmPath) {
  $candidates = @(
    (Get-Command nssm.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
    (Join-Path $pkg 'nssm.exe'),
    (Join-Path $InstallDir 'nssm.exe')
  ) | Where-Object { $_ -and (Test-Path $_) }
  $NssmPath = $candidates | Select-Object -First 1
}
if (-not $NssmPath) {
  Write-Error "nssm.exe not found. Install it with 'winget install NSSM.NSSM' (or download from https://nssm.cc) and re-run, or pass -NssmPath."
}
Step "Using NSSM at $NssmPath"

# --- locate node -----------------------------------------------------------
$bundledNode = Join-Path $pkg 'node\node.exe'
if (Test-Path $bundledNode) {
  $nodeSrc = Split-Path $bundledNode
  $nodeExe = Join-Path $InstallDir 'node\node.exe'
} else {
  $sys = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $sys) { Write-Error 'This package has no node\ folder and no system Node.js was found. Install Node.js 26 (winget install OpenJS.NodeJS) or use the full release zip.' }
  $ver = (& $sys.Source --version).TrimStart('v')
  if ([int]($ver.Split('.')[0]) -lt 26) { Write-Error "Node.js $ver found; 26 or newer is required." }
  $nodeSrc = $null
  $nodeExe = $sys.Source
}

# --- stop existing service --------------------------------------------------
$existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existing) {
  Step "Stopping existing service $ServiceName"
  if ($existing.Status -ne 'Stopped') { Stop-Service -Name $ServiceName -Force; $existing.WaitForStatus('Stopped', '00:00:45') }
}

# --- copy files -------------------------------------------------------------
Step "Installing application to $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
& robocopy (Join-Path $pkg 'app') (Join-Path $InstallDir 'app') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Write-Error "robocopy failed copying app\ (exit $LASTEXITCODE)" }
if ($nodeSrc) {
  & robocopy $nodeSrc (Join-Path $InstallDir 'node') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Write-Error "robocopy failed copying node\ (exit $LASTEXITCODE)" }
}
$main = Join-Path $InstallDir 'app\dist\main.js'
if (-not (Test-Path $main)) { Write-Error "Expected $main after copy; is this the release zip?" }

# --- data directory ---------------------------------------------------------
Step "Preparing $DataDir"
foreach ($d in 'secrets', 'data', 'logs') { New-Item -ItemType Directory -Force -Path (Join-Path $DataDir $d) | Out-Null }
$envFile = Join-Path $DataDir 'collector.env'
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $pkg 'collector.env.example') $envFile
  if ($DataDir -ne "$env:ProgramData\SpireBridge") {
    (Get-Content $envFile) -replace [regex]::Escape("$env:ProgramData\SpireBridge"), $DataDir | Set-Content $envFile
  }
  Write-Host "    created $envFile — edit NETBOX_BASE_URL, NETBOX_USERNAME, CLOUD_BASE_URL" -ForegroundColor Yellow
}

# Well-known SIDs so the script works on localized Windows.
$sidSystem = '*S-1-5-18'; $sidAdmins = '*S-1-5-32-544'
$acct = switch -Regex ($ServiceAccount) {
  '^NT AUTHORITY\\LocalService$'   { '*S-1-5-19' }
  '^NT AUTHORITY\\NetworkService$' { '*S-1-5-20' }
  default { $ServiceAccount }
}
Step "Restricting permissions (service account: $ServiceAccount)"
$secrets = Join-Path $DataDir 'secrets'
& icacls $secrets /inheritance:r /grant:r "${sidSystem}:(OI)(CI)F" "${sidAdmins}:(OI)(CI)F" "${acct}:(OI)(CI)R" | Out-Null
foreach ($d in 'data', 'logs') {
  & icacls (Join-Path $DataDir $d) /inheritance:r /grant:r "${sidSystem}:(OI)(CI)F" "${sidAdmins}:(OI)(CI)F" "${acct}:(OI)(CI)M" | Out-Null
}
& icacls $envFile /inheritance:r /grant:r "${sidSystem}:F" "${sidAdmins}:F" "${acct}:R" | Out-Null

# --- register service -------------------------------------------------------
Step "Registering service $ServiceName"
if (-not $existing) {
  & $NssmPath install $ServiceName $nodeExe | Out-Null
}
$params = "--env-file=`"$envFile`" `"$main`""
& $NssmPath set $ServiceName Application $nodeExe | Out-Null
& $NssmPath set $ServiceName AppParameters $params | Out-Null
& $NssmPath set $ServiceName AppDirectory (Join-Path $InstallDir 'app') | Out-Null
& $NssmPath set $ServiceName DisplayName 'Spire Bridge Collector' | Out-Null
& $NssmPath set $ServiceName Description 'Reads LenelS2 NetBox activity over NBAPI (read-only) and forwards it to the Spire bridge cloud service. Outbound connections only.' | Out-Null
& $NssmPath set $ServiceName Start SERVICE_DELAYED_AUTO_START | Out-Null
& $NssmPath set $ServiceName ObjectName $ServiceAccount | Out-Null
& $NssmPath set $ServiceName AppEnvironmentExtra 'NODE_ENV=production' | Out-Null
# Clean stop: Ctrl+C (the collector handles SIGINT), 20 s grace, then harder methods.
& $NssmPath set $ServiceName AppStopMethodSkip 0 | Out-Null
& $NssmPath set $ServiceName AppStopMethodConsole 20000 | Out-Null
# Crash handling: always restart, 5 s delay, throttle rapid loops.
& $NssmPath set $ServiceName AppExit Default Restart | Out-Null
& $NssmPath set $ServiceName AppRestartDelay 5000 | Out-Null
& $NssmPath set $ServiceName AppThrottle 10000 | Out-Null
# Logs: JSON lines to logs\collector.log, rotated at 10 MB or daily, old files kept.
$log = Join-Path $DataDir 'logs\collector.log'
& $NssmPath set $ServiceName AppStdout $log | Out-Null
& $NssmPath set $ServiceName AppStderr $log | Out-Null
& $NssmPath set $ServiceName AppRotateFiles 1 | Out-Null
& $NssmPath set $ServiceName AppRotateOnline 1 | Out-Null
& $NssmPath set $ServiceName AppRotateSeconds 86400 | Out-Null
& $NssmPath set $ServiceName AppRotateBytes 10485760 | Out-Null
# If NSSM itself dies, let the Service Control Manager restart it too.
& sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/30000/restart/60000 | Out-Null

# --- start ------------------------------------------------------------------
$missing = @('netbox_password', 'cloud_secret') | Where-Object { -not (Test-Path (Join-Path $secrets $_)) }
if ($missing) {
  Write-Host ''
  Write-Host 'Service installed but NOT started. Create these files (contents only, no newline needed), then Start-Service:' -ForegroundColor Yellow
  foreach ($m in $missing) { Write-Host "    $secrets\$m" -ForegroundColor Yellow }
  Write-Host "  e.g.  Set-Content -NoNewline -Path '$secrets\cloud_secret' -Value 'spire-collector-1.XXXX'"
  Write-Host "  then  Start-Service $ServiceName"
} elseif ($NoStart) {
  Write-Host "Installed. Start with: Start-Service $ServiceName"
} else {
  Step "Starting $ServiceName"
  Start-Service -Name $ServiceName
  Start-Sleep -Seconds 3
  Get-Service -Name $ServiceName | Format-Table Name, Status, StartType -AutoSize
  Write-Host "Logs: Get-Content -Tail 50 -Wait `"$log`""
  Write-Host "Health: Invoke-RestMethod http://127.0.0.1:9108/ (if HEALTH_PORT is set in collector.env)"
}
