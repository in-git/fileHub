param(
  [switch]$WebOnly,
  [switch]$SkipBackend,
  [switch]$Restart
)

$ErrorActionPreference = 'Stop'

$scriptDir = $PSScriptRoot
$root = Split-Path $scriptDir -Parent
$backendDir = Join-Path $root 'backend'
$frontendDir = Join-Path $root 'frontend'
$desktopDir = Join-Path $root 'desktop'
$logDir = Join-Path $scriptDir 'logs'

if (-not (Test-Path $logDir)) {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}

function Test-Port([int]$Port) {
  return $null -ne (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Wait-ForPort([int]$Port, [int]$TimeoutSec) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    if (Test-Port $Port) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}

function Wait-ForDesktopApp([int]$TimeoutSec) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $proc = Get-Process -Name 'filehub' -ErrorAction SilentlyContinue |
      Where-Object { $_.MainWindowHandle -ne 0 } |
      Select-Object -First 1
    if ($proc) { return $proc }
    Start-Sleep -Seconds 1
  }
  return $null
}

function Get-ProjectDesktopProcess {
  return Get-Process -Name 'filehub' -ErrorAction SilentlyContinue |
    Where-Object {
      $_.Path -and $_.Path.StartsWith($desktopDir, [StringComparison]::OrdinalIgnoreCase)
    }
}

function Start-NpmDev([string]$Dir, [string]$Name, [string]$LogName) {
  Write-Output "Starting $Name dev in $Dir"
  $outLog = Join-Path $logDir "$LogName.out.log"
  $errLog = Join-Path $logDir "$LogName.err.log"

  # 用最小化窗口而不是完全隐藏：出错时用户能看到窗口，日志也落盘可查。
  Start-Process -FilePath 'cmd.exe' `
    -ArgumentList @('/c', "cd /d `"$Dir`" && npm run dev") `
    -WindowStyle Minimized `
    -RedirectStandardOutput $outLog `
    -RedirectStandardError $errLog

  Write-Output "  stdout: $outLog"
  Write-Output "  stderr: $errLog"
}

function Show-LogTail([string]$LogName) {
  foreach ($suffix in @('err.log', 'out.log')) {
    $path = Join-Path $logDir "$LogName.$suffix"
    if (Test-Path $path) {
      $lines = @(Get-Content -Path $path -ErrorAction SilentlyContinue)
      if ($lines.Count -gt 0) {
        Write-Output "--- $LogName.$suffix (tail) ---"
        $lines | Select-Object -Last 15 | ForEach-Object { Write-Output $_ }
      }
    }
  }
}

Write-Output '=== FileHub Debug Launcher ==='
Write-Output ''

$launchOk = $false

if ($WebOnly) {
  Write-Output 'Mode: WEB (Node backend + browser frontend)'

  if ($SkipBackend) {
    Write-Output 'Backend startup skipped (-SkipBackend).'
    $launchOk = $true
  } else {
    if (Test-Port 51837) {
      Write-Output 'Backend already listening on 51837, skipped.'
      $launchOk = $true
    } else {
      Start-NpmDev $backendDir 'backend' 'backend'
      if (Wait-ForPort 51837 60) {
        Write-Output 'Backend is listening on 51837.'
        $launchOk = $true
      } else {
        Write-Output '[ERROR] Backend did not start within 60s. See log tail:'
        Show-LogTail 'backend'
      }
    }
  }

  if ($launchOk) {
    if (Test-Port 42719) {
      Write-Output 'Frontend already listening on 42719, skipped.'
    } else {
      Start-NpmDev $frontendDir 'frontend' 'frontend'
      if (Wait-ForPort 42719 90) {
        Write-Output 'Frontend is listening on 42719.'
      } else {
        $launchOk = $false
        Write-Output '[ERROR] Frontend did not start within 90s. See log tail:'
        Show-LogTail 'frontend'
      }
    }
  }
} else {
  Write-Output 'Mode: DESKTOP (Tauri + Rust built-in backend, no Node process)'

  $conn = Get-NetTCPConnection -LocalPort 51837 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if ($conn) {
    $ownerName = (Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue).ProcessName
    Write-Output "WARNING: Port 51837 is occupied by $ownerName (PID $($conn.OwningProcess))."
    Write-Output '         Tauri will skip its built-in HTTP service if it cannot bind.'
  }

  $existing = Get-ProjectDesktopProcess
  if ($existing) {
    $pids = ($existing | ForEach-Object { $_.Id }) -join ', '
    if ($Restart) {
      Write-Output "Stopping existing Desktop app (PID $pids) ..."
      $existing | Stop-Process -Force
      Start-Sleep -Seconds 2
    } else {
      Write-Output "Desktop app already running (PID $pids)."
      Write-Output '  Use -Restart (dev.bat restart) to relaunch with latest code.'
      Write-Output '  Waiting for its window ...'
      if (Wait-ForDesktopApp 10) {
        Write-Output 'Desktop window is ready.'
        $launchOk = $true
      } else {
        Write-Output '[ERROR] Existing process has no window; use -Restart to recover.'
      }
    }
  }

  if (-not $existing -or $Restart) {
    Start-NpmDev $desktopDir 'desktop' 'desktop'
    Write-Output 'Waiting for Tauri window (first build may take a few minutes) ...'
    $app = Wait-ForDesktopApp 300
    if ($app) {
      Write-Output "Desktop window is ready (PID $($app.Id))."
      $launchOk = $true
      if (Wait-ForPort 51837 30) {
        Write-Output 'Rust HTTP service is listening on 51837.'
      } else {
        Write-Output 'WARNING: Rust HTTP service on 51837 is not listening yet.'
        Show-LogTail 'desktop'
      }
    } else {
      Write-Output '[ERROR] Tauri window did not appear within 300s. See log tail:'
      Show-LogTail 'desktop'
      $launchOk = $false
    }
  }
}

Write-Output ''
if ($launchOk) {
  Write-Output 'Debug mode launched.'
} else {
  Write-Output 'Debug mode FAILED to launch. Check logs above.'
}
Write-Output ''
Write-Output 'Usage:'
Write-Output '  .\script\dev.bat                 Desktop debug (Tauri + Rust backend)'
Write-Output '  .\script\dev.bat restart          Restart desktop with latest code'
Write-Output '  .\script\dev.bat web              Web debug (Node backend + browser frontend)'
Write-Output '  .\script\dev.bat skip-backend     Web frontend only, no backend'
Write-Output ''

if ($launchOk) { exit 0 } else { exit 1 }
