#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Remove the Spire bridge collector service. Keeps collector.env, secrets and the spool
  unless -PurgeData is given.
#>
[CmdletBinding()]
param(
  [string]$InstallDir = "$env:ProgramFiles\SpireBridge",
  [string]$DataDir = "$env:ProgramData\SpireBridge",
  [string]$ServiceName = 'SpireBridgeCollector',
  [string]$NssmPath,
  [switch]$PurgeData
)
$ErrorActionPreference = 'Stop'

if (-not $NssmPath) {
  $NssmPath = @(
    (Get-Command nssm.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
    (Join-Path $PSScriptRoot 'nssm.exe'),
    (Join-Path $InstallDir 'nssm.exe')
  ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}

$svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($svc) {
  if ($svc.Status -ne 'Stopped') { Stop-Service -Name $ServiceName -Force; $svc.WaitForStatus('Stopped', '00:00:45') }
  if ($NssmPath) { & $NssmPath remove $ServiceName confirm | Out-Null } else { & sc.exe delete $ServiceName | Out-Null }
  Write-Host "Removed service $ServiceName"
} else {
  Write-Host "Service $ServiceName not present"
}

if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir; Write-Host "Removed $InstallDir" }
if ($PurgeData) {
  if (Test-Path $DataDir) { Remove-Item -Recurse -Force $DataDir; Write-Host "Removed $DataDir (config, secrets, spool, logs)" }
} else {
  Write-Host "Kept $DataDir (collector.env, secrets, spool, logs). Use -PurgeData to delete it."
}
