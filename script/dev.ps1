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
Write-Output ''

if ($WebOnly) {
  # Web 模式：Node backend + 浏览器前端
  Write-Output 'Mode: WEB (Node backend + browser frontend)'

  if ($SkipBackend) {
    Write-Output 'Backend startup skipped (-SkipBackend).'
  } else {
    if (Test-Port 51837) {
      Write-Output 'Backend already listening on 51837, skipped.'
    } else {
      Start-NpmDev $backendDir 'Backend'
    }
  }

  if (Test-Port 42719) {
    Write-Output 'Frontend already listening on 42719, skipped.'
  } else {
    Start-NpmDev $frontendDir 'Frontend'
  }
} else {
  # 桌面模式：Rust 内置 HTTP 服务接管 51837，绝不启动 Node backend。
  Write-Output 'Mode: DESKTOP (Tauri + Rust built-in backend, no Node process)'

  if (Test-Port 51837) {
    $conn = Get-NetTCPConnection -LocalPort 51837 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    $ownerName = if ($conn) { (Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue).ProcessName } else { 'unknown' }
    Write-Output "WARNING: Port 51837 is occupied by $ownerName (PID $($conn.OwningProcess))."
    Write-Output '         Tauri will skip its built-in HTTP service and the app may fall back to the old backend.'
    Write-Output '         Stop that process and rerun to use the Rust backend.'
  }

  $desktop = Get-Process -Name 'filehub' -ErrorAction SilentlyContinue
  if ($desktop) {
    Write-Output 'Desktop app already running, skipped.'
  } else {
    Start-NpmDev $desktopDir 'Desktop (Tauri)'
  }
}

Start-Sleep -Seconds 3
Write-Output ''
if ($WebOnly) {
  Write-Output 'Debug mode launched (WEB).'
  Write-Output '  Frontend: http://localhost:42719'
  Write-Output "  Backend:  http://localhost:51837$(if ($SkipBackend) { ' (skipped)' })"
} else {
  Write-Output 'Debug mode launched (DESKTOP).'
  Write-Output '  Tauri window (auto starts frontend)'
  Write-Output '  Rust HTTP service: http://localhost:51837 (for browser extension / QR share)'
}
Write-Output ''
Write-Output 'Usage:'
Write-Output '  .\script\dev.bat                 Desktop debug (Tauri + Rust backend)'
Write-Output '  .\script\dev.bat web              Web debug (Node backend + browser frontend)'
Write-Output '  .\script\dev.bat skip-backend     Web frontend only, no backend'
Write-Output '  .\script\dev.ps1 -WebOnly -SkipBackend   Same as skip-backend'
Write-Output ''
