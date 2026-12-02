param(
  [switch]$SkipBackend,
  [switch]$SkipFrontend,
  [switch]$SkipExtension,
  [switch]$SkipDesktop
)

$ErrorActionPreference = 'Stop'

$scriptDir = $PSScriptRoot
$root = Split-Path $scriptDir -Parent
$frontendDir = Join-Path $root 'frontend'
$extensionDir = Join-Path $root 'extension'
$desktopDir = Join-Path $root 'desktop'

$releaseDir = Join-Path $root 'release'
$extensionRelease = Join-Path $releaseDir 'extension'
$desktopRelease = Join-Path $releaseDir 'desktop'
$frontendRelease = Join-Path $releaseDir 'frontend'

foreach ($dir in @($releaseDir, $extensionRelease, $desktopRelease, $frontendRelease)) {
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
}

function Invoke-Npm([string]$dir, [string[]]$arguments) {
  Push-Location $dir
  try {
    & npm @arguments
    if ($LASTEXITCODE -ne 0) { throw "npm failed: npm $($arguments -join ' ') in $dir" }
  } finally {
    Pop-Location
  }
}

function Reset-Dir([string]$dir) {
  if (Test-Path -LiteralPath $dir) { [System.IO.Directory]::Delete($dir, $true) }
  New-Item -ItemType Directory -Path $dir | Out-Null
}

Write-Output '[1/5] Building backend'
if (-not $SkipBackend) {
  Invoke-Npm (Join-Path $root 'backend') @('run', 'build')
}

Write-Output '[2/5] Building frontend'
if (-not $SkipFrontend) {
  Invoke-Npm $frontendDir @('run', 'build')
}

if (-not $SkipExtension) {
  Write-Output '[3/5] Syncing frontend dist into extension'
  foreach ($name in @('assets', 'src')) {
    $path = Join-Path $extensionDir $name
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
  }
  Get-ChildItem -LiteralPath (Join-Path $frontendDir 'dist') -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $extensionDir -Recurse -Force
  }

  Write-Output '[4/5] Packing browser extension'
  Reset-Dir $extensionRelease
  $extensionZip = Join-Path $extensionRelease 'filehub-extension.zip'
  $oldExtensionZip = Join-Path $extensionDir 'filehub-extension.zip'
  if (Test-Path -LiteralPath $oldExtensionZip) { Remove-Item -LiteralPath $oldExtensionZip -Force }

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::Open($extensionZip, 'Create')
  try {
    Get-ChildItem -LiteralPath $extensionDir -Recurse -File |
      Where-Object { $_.Extension -ne '.zip' -and $_.Name -ne 'pack.ps1' } |
      ForEach-Object {
        $relative = $_.FullName.Substring($extensionDir.Length + 1).Replace('\', '/')
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
          $zip, $_.FullName, $relative, [System.IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
      }
  } finally {
    $zip.Dispose()
  }

  $unpacked = Join-Path $extensionRelease 'unpacked'
  New-Item -ItemType Directory -Path $unpacked | Out-Null
  Get-ChildItem -LiteralPath $extensionDir -Force |
    Where-Object { $_.Extension -ne '.zip' -and $_.Name -ne 'pack.ps1' } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $unpacked -Recurse -Force }
  Write-Output "Created: $extensionZip"

  Reset-Dir $frontendRelease
  Get-ChildItem -LiteralPath (Join-Path $frontendDir 'dist') -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $frontendRelease -Recurse -Force
  }
}

if (-not $SkipDesktop) {
  Write-Output '[5/5] Packing desktop app'
  Get-Process -Name filehub -ErrorAction SilentlyContinue | Stop-Process -Force

  $resources = Join-Path $desktopDir 'src-tauri/resources'
  Reset-Dir $resources
  New-Item -ItemType Directory -Path (Join-Path $resources 'runtime') | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $resources 'backend') | Out-Null
  Copy-Item -LiteralPath 'D:/data/nodejs/node-v24.19.0-win-x64/node.exe' -Destination (Join-Path $resources 'runtime/node.exe') -Force
  Copy-Item -LiteralPath (Join-Path $root 'backend/dist') -Destination (Join-Path $resources 'backend/dist') -Recurse -Force
  Copy-Item -LiteralPath (Join-Path $root 'backend/node_modules') -Destination (Join-Path $resources 'backend/node_modules') -Recurse -Force
  Copy-Item -LiteralPath (Join-Path $root 'backend/package.json') -Destination (Join-Path $resources 'backend/package.json') -Force

  $builtResources = Join-Path $desktopDir 'src-tauri/target/release/resources'
  if (Test-Path -LiteralPath $builtResources) { [System.IO.Directory]::Delete($builtResources, $true) }

  Push-Location $desktopDir
  try {
    & npx tauri build
    if ($LASTEXITCODE -ne 0) { throw 'tauri build failed' }
  } finally {
    Pop-Location
  }

  Reset-Dir $desktopRelease
  $bundleDir = Join-Path $desktopDir 'src-tauri/target/release/bundle/nsis'
  $setup = Get-ChildItem -LiteralPath $bundleDir -Filter '*-setup.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $setup) { throw 'NSIS installer not found' }
  Copy-Item -LiteralPath $setup.FullName -Destination (Join-Path $desktopRelease $setup.Name) -Force

  $appExe = Join-Path $desktopDir 'src-tauri/target/release/filehub.exe'
  if (Test-Path -LiteralPath $appExe) {
    Copy-Item -LiteralPath $appExe -Destination (Join-Path $desktopRelease 'FileHub.exe') -Force
  }
  $builtResources = Join-Path $desktopDir 'src-tauri/target/release/resources'
  $releaseResources = Join-Path $desktopRelease 'resources'
  if (Test-Path -LiteralPath $builtResources) {
    if (Test-Path -LiteralPath $releaseResources) { [System.IO.Directory]::Delete($releaseResources, $true) }
    Copy-Item -LiteralPath $builtResources -Destination $releaseResources -Recurse -Force
  }
  Write-Output "Created: $(Join-Path $desktopRelease $setup.Name)"
}

foreach ($name in @('filehub-extension.zip', 'FileHub.exe')) {
  $old = Join-Path $root $name
  if (Test-Path -LiteralPath $old) {
    try { [System.IO.File]::Delete($old) } catch { Write-Output "Skipped locked file: $old" }
  }
}
Get-ChildItem -LiteralPath $root -Filter 'FileHub_*_setup.exe' -File |
  ForEach-Object {
    try { [System.IO.File]::Delete($_.FullName) } catch { Write-Output "Skipped locked file: $($_.FullName)" }
  }

Write-Output 'Done. Outputs are in the release directory.'
