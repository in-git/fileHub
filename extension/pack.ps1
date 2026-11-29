param(
  [string]$Target,
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$extDir = $PSScriptRoot
$repoRoot = Split-Path $extDir -Parent
$manifestPath = Join-Path $extDir 'manifest.json'

# 1. 版本号 +1（patch）
$text = [System.IO.File]::ReadAllText($manifestPath)
$pattern = '"version"\s*:\s*"(\d+)\.(\d+)\.(\d+)"'
$match = [regex]::Match($text, $pattern)
if (-not $match.Success) { throw 'manifest.json 中未找到 version 字段' }
$newVersion = "$($match.Groups[1].Value).$($match.Groups[2].Value).$([int]$match.Groups[3].Value + 1)"
$text = [regex]::Replace($text, $pattern, "`"version`": `"$newVersion`"", 1)
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($manifestPath, $text, $utf8)
Write-Output "版本号: $newVersion"

# 2. 构建前端并同步产物
if (-not $SkipBuild) {
  Push-Location (Join-Path $repoRoot 'frontend')
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }
  } finally {
    Pop-Location
  }
}

foreach ($dir in @('assets', 'src')) {
  $p = Join-Path $extDir $dir
  if (Test-Path $p) { Remove-Item $p -Recurse -Force }
}
Copy-Item (Join-Path $repoRoot 'frontend\dist\*') $extDir -Recurse -Force

# 3. 定位 Edge 已加载的插件目录
function Find-ExtensionTarget {
  $root = Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data'
  if (-not (Test-Path $root)) { return $null }
  foreach ($profile in Get-ChildItem $root -Directory -ErrorAction SilentlyContinue) {
    $unpacked = Join-Path $profile.FullName 'UnpackedExtensions'
    if (-not (Test-Path $unpacked)) { continue }
    foreach ($dir in Get-ChildItem $unpacked -Directory -ErrorAction SilentlyContinue) {
      $mf = Join-Path $dir.FullName 'manifest.json'
      if (-not (Test-Path $mf)) { continue }
      try {
        $m = [System.IO.File]::ReadAllText($mf) | ConvertFrom-Json
        if ($m.name -eq '文龙多通网盘' -or $m.name -eq 'FileHub 文件空间') { return $dir.FullName }
      } catch {
        continue
      }
    }
  }
  return $null
}

if (-not $Target) { $Target = Find-ExtensionTarget }
if (-not $Target) {
  $Target = 'C:\WenlongDrive'
  Write-Output "未找到 Edge 已加载目录，将在 $Target 创建，请在 edge://extensions 中从该目录加载。"
}
if (-not (Test-Path $Target)) { New-Item -ItemType Directory -Path $Target | Out-Null }

# 4. 镜像同步（不同步压缩包）
robocopy $extDir $Target /MIR /NFL /NDL /NJH /NJS /NP /XF *.zip | Out-Null
if ($LASTEXITCODE -ge 8) { throw "同步失败，robocopy 退出码: $LASTEXITCODE" }
Write-Output "已同步到: $Target"

# 5. 生成固定文件名的 zip（正斜杠路径，避免 Edge 导入后资源路径丢失）
$zipPath = Join-Path $extDir 'filehub-extension.zip'
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  Get-ChildItem $extDir -Recurse -File |
    Where-Object { $_.FullName -ne $zipPath -and $_.Extension -ne '.zip' -and $_.Name -ne 'pack.ps1' } |
    ForEach-Object {
      $relative = $_.FullName.Substring($extDir.Length + 1).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip, $_.FullName, $relative, [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
} finally {
  $zip.Dispose()
}
Write-Output "已打包: $zipPath"
