param(
  [switch]$WebOnly,
  [switch]$SkipBackend
)

$ErrorActionPreference = 'Stop'

$scriptDir = $PSScriptRoot
$root = Split-Path $scriptDir -Parent
$backendDir = Join-Path $root 'backend'
$frontendDir = Join-Path $root 'frontend'
$desktopDir = Join-Path $root 'desktop'

function Test-Port([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  return $null -ne $conn
}

function Start-NpmDev([string]$Dir, [string]$Name) {
  Write-Output "Starting $Name dev in $Dir"
  Start-Process -FilePath 'cmd.exe' `
    -ArgumentList @('/c', "cd /d `"$Dir`" && npm run dev") `
    -WindowStyle Hidden
}

Write-Output '=== FileHub Debug Launcher ==='

if (-not $SkipBackend) {
  if (Test-Port 51837) {
    Write-Output 'Backend already listening on 51837, skipped.'
  } else {
    Start-NpmDev $backendDir 'Backend'
  }
}

if ($WebOnly) {
  if (Test-Port 42719) {
    Write-Output 'Frontend already listening on 42719, skipped.'
  } else {
    Start-NpmDev $frontendDir 'Frontend'
  }
} else {
  $desktop = Get-Process -Name 'filehub' -ErrorAction SilentlyContinue
  if ($desktop) {
    Write-Output 'Desktop app already running, skipped.'
  } else {
    Start-NpmDev $desktopDir 'Desktop (Tauri)'
  }
}

Start-Sleep -Seconds 3
Write-Output ''
Write-Output 'Debug mode launched.'
Write-Output '  Frontend: http://localhost:42719'
Write-Output '  Backend:  http://localhost:51837'
if (-not $WebOnly) {
  Write-Output '  Desktop:  Tauri dev window (auto starts frontend)'
}
Write-Output ''
Write-Output 'Usage:'
Write-Output '  .\script\dev.ps1           # backend + desktop (with frontend)'
Write-Output '  .\script\dev.ps1 -WebOnly   # backend + frontend only'
Write-Output '  .\script\dev.ps1 -SkipBackend'
