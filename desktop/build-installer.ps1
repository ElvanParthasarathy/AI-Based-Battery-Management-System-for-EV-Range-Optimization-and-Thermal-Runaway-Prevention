[CmdletBinding()]
param(
  [string]$Version = '',
  [switch]$SkipChecks,
  [switch]$SkipSmokeTest,
  [switch]$Publish
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Invoke-Checked {
  param(
    [scriptblock]$Command,
    [string]$FailureMessage
  )
  & $Command
  if ($LASTEXITCODE -ne 0) {
    throw $FailureMessage
  }
}

function Find-Iscc {
  $candidates = @(
    'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
    'C:\Program Files\Inno Setup 6\ISCC.exe',
    (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
  )
  foreach ($path in $candidates) {
    if (Test-Path -LiteralPath $path) {
      return $path
    }
  }
  $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

$iscc = Find-Iscc
if (-not $iscc) {
  Write-Host 'Inno Setup 6 not found. Installing automatically via winget...'
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw 'Inno Setup 6 is required and winget was not found. Install Inno Setup 6 manually and rerun.'
  }
  Invoke-Checked {
    winget install --id JRSoftware.InnoSetup -e --accept-package-agreements --accept-source-agreements --silent
  } 'Failed to install Inno Setup 6 via winget'
  $iscc = Find-Iscc
  if (-not $iscc) {
    throw 'Inno Setup 6 installed but ISCC.exe could not be located.'
  }
}
Write-Host "Using Inno Setup compiler: $iscc"

$cacheRoot = Join-Path $env:LOCALAPPDATA 'Jekel BMS Shared\build-cache'
New-Item -ItemType Directory -Path $cacheRoot -Force | Out-Null

$electronDir = Join-Path $cacheRoot 'electron-43.2.0-win32-x64'
$electronVersionFile = Join-Path $electronDir 'version'
$expectedElectronHash = 'EBA5F5088AF40ECB364FE258809C79A5234C6ECE5A75C64722772EBA01B02786'
if (-not ((Test-Path -LiteralPath $electronVersionFile) -and ((Get-Content -Raw $electronVersionFile).Trim().TrimStart('v') -eq '43.2.0'))) {
  $electronZip = Join-Path $cacheRoot 'electron-v43.2.0-win32-x64.zip'
  if (-not ((Test-Path -LiteralPath $electronZip) -and ((Get-FileHash -LiteralPath $electronZip).Hash -eq $expectedElectronHash))) {
    Write-Host 'Downloading Electron 43.2.0 win32-x64 runtime...'
    Invoke-Checked {
      curl.exe -fsSL --connect-timeout 30 --max-time 300 --retry 3 -o $electronZip 'https://github.com/electron/electron/releases/download/v43.2.0/electron-v43.2.0-win32-x64.zip'
    } 'Failed to download Electron 43.2.0 runtime'
    if ((Get-FileHash -LiteralPath $electronZip).Hash -ne $expectedElectronHash) {
      Remove-Item -LiteralPath $electronZip -Force -ErrorAction SilentlyContinue
      throw 'Downloaded Electron runtime failed SHA-256 verification.'
    }
  }
  if (Test-Path -LiteralPath $electronDir) {
    Remove-Item -LiteralPath $electronDir -Recurse -Force
  }
  Expand-Archive -LiteralPath $electronZip -DestinationPath $electronDir -Force
}
Write-Host "Using Electron runtime: $electronDir"

$qemuCandidates = @(
  (Join-Path $root '..\Espressif-QEMU'),
  (Join-Path $env:APPDATA 'Jekel BMS Shared\qemu-runtime'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Jekel BMS\resources\qemu-runtime'),
  (Join-Path $cacheRoot 'qemu-runtime')
)
$qemuDir = $null
foreach ($cand in $qemuCandidates) {
  $qBin = Join-Path $cand 'qemu\bin\qemu-system-xtensa.exe'
  $eBin = Join-Path $cand 'esptool-windows-amd64\esptool.exe'
  if ((Test-Path -LiteralPath $qBin) -and (Test-Path -LiteralPath $eBin)) {
    $qemuDir = (Resolve-Path -LiteralPath $cand).Path
    break
  }
}
if (-not $qemuDir) {
  $qemuDir = Join-Path $cacheRoot 'qemu-runtime'
  $qArch = Join-Path $cacheRoot 'qemu-esp-develop-9.2.2-20261109.tar.xz'
  $eArch = Join-Path $cacheRoot 'esptool-v5.7.0-windows-amd64.zip'
  $expectedQemuHash = '1FFA852B5F80AC6D51CDFAC463658323C27A22B94C0D7E74B58065B00B2BF25F'
  $expectedEsptoolHash = 'C97911246149141EAB535B3A6DD5367CD3C16BA17098BCE27AC6AF780708C9E9'
  if (-not ((Test-Path -LiteralPath $qArch) -and ((Get-FileHash -LiteralPath $qArch).Hash -eq $expectedQemuHash))) {
    Write-Host 'Downloading Espressif QEMU 9.2.2 runtime...'
    Invoke-Checked {
      curl.exe -fsSL --connect-timeout 30 --max-time 300 --retry 3 -o $qArch 'https://github.com/espressif/qemu/releases/download/esp-develop-9.2.2-20261109/qemu-xtensa-softmmu-esp_develop_9.2.2_20261109-x86_64-w64-mingw32.tar.xz'
    } 'Failed to download QEMU runtime'
    if ((Get-FileHash -LiteralPath $qArch).Hash -ne $expectedQemuHash) { throw 'QEMU archive checksum mismatch' }
  }
  if (-not ((Test-Path -LiteralPath $eArch) -and ((Get-FileHash -LiteralPath $eArch).Hash -eq $expectedEsptoolHash))) {
    Write-Host 'Downloading esptool 5.7.0...'
    Invoke-Checked {
      curl.exe -fsSL --connect-timeout 30 --max-time 300 --retry 3 -o $eArch 'https://github.com/espressif/esptool/releases/download/v5.7.0/esptool-v5.7.0-windows-amd64.zip'
    } 'Failed to download esptool'
    if ((Get-FileHash -LiteralPath $eArch).Hash -ne $expectedEsptoolHash) { throw 'esptool archive checksum mismatch' }
  }
  if (Test-Path -LiteralPath $qemuDir) { Remove-Item -LiteralPath $qemuDir -Recurse -Force }
  New-Item -ItemType Directory -Path "$qemuDir\e-extract" -Force | Out-Null
  Invoke-Checked { tar -xf $qArch -C $qemuDir } 'Failed to extract QEMU archive'
  Expand-Archive -LiteralPath $eArch -DestinationPath "$qemuDir\e-extract" -Force
  $eExe = Get-ChildItem "$qemuDir\e-extract" -Filter 'esptool.exe' -Recurse | Select-Object -First 1
  if (-not $eExe) { throw 'esptool.exe missing from archive' }
  Move-Item $eExe.Directory.FullName "$qemuDir\esptool-windows-amd64"
  Remove-Item -Recurse -Force "$qemuDir\e-extract"
}
Write-Host "Using QEMU runtime: $qemuDir"

$ptyMod = Join-Path $root 'desktop\node_modules\@lydell\node-pty'
$ptyBin = Join-Path $root 'desktop\node_modules\@lydell\node-pty-win32-x64'
if (-not ((Test-Path -LiteralPath $ptyMod) -and (Test-Path -LiteralPath $ptyBin))) {
  Write-Host 'Installing desktop Windows PTY dependencies...'
  Push-Location (Join-Path $root 'desktop')
  try {
    Invoke-Checked { npm ci --no-audit --no-fund --omit=dev } 'Desktop PTY dependency install failed'
  } finally {
    Pop-Location
  }
}

Write-Host 'Building frontend assets...'
Invoke-Checked { npm run build } 'Frontend build failed'

if (-not $SkipChecks) {
  Write-Host 'Running TypeScript, Node, and Python test suites...'
  Invoke-Checked { npx tsc --noEmit } 'TypeScript check failed'
  Invoke-Checked { node --test tests/updater.test.cjs tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs } 'Node tests failed'
  Invoke-Checked { python -B -m unittest discover -s tests -v } 'Python tests failed'
}

if (-not $Version) {
  $pkg = Get-Content -Raw (Join-Path $root 'desktop\package.json') | ConvertFrom-Json
  $Version = $pkg.version
}

$stageOut = Join-Path $root 'release\local-build'
if (Test-Path -LiteralPath $stageOut) {
  Remove-Item -LiteralPath $stageOut -Recurse -Force
}

$pkgArgs = @(
  '-B', (Join-Path $root 'desktop\package.py'),
  $electronDir,
  '--out', $stageOut,
  '--qemu-runtime', $qemuDir,
  '--version', $Version,
  '--iscc', $iscc
)
if (-not $SkipSmokeTest) {
  $pkgArgs += '--smoke-test'
}

Write-Host "Packaging Jekel BMS v$Version installer..."
Invoke-Checked { python @pkgArgs } 'Installer packaging or smoke test failed'

$builtExe = Join-Path $stageOut 'BMS-Lab-Setup-x64.exe'
if (-not (Test-Path -LiteralPath $builtExe)) {
  throw "Expected installer was not produced at $builtExe"
}

$releaseDir = Join-Path $root 'release'
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null
$finalExe = Join-Path $releaseDir 'BMS-Lab-Setup-x64.exe'
Copy-Item -LiteralPath $builtExe -Destination $finalExe -Force
$hash = (Get-FileHash -LiteralPath $finalExe).Hash.ToLowerInvariant()
"$hash  BMS-Lab-Setup-x64.exe" | Set-Content -Encoding ascii (Join-Path $releaseDir 'SHA256SUMS.txt')

Write-Host ''
Write-Host "Installer built successfully: $finalExe"
Write-Host "SHA256: $hash"

if ($Publish) {
  if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    throw 'gh CLI is required for -Publish'
  }
  $tag = "v$Version"
  Write-Host "Publishing GitHub Release $tag..."
  Invoke-Checked {
    gh release create $tag $finalExe (Join-Path $releaseDir 'SHA256SUMS.txt') --title "Jeison BMS $tag" --notes "Local verified Windows x64 installer for $tag (SHA-256 in SHA256SUMS.txt)."
  } "Failed to publish GitHub Release $tag"
}
