# Muse Windows packaging script
#
# Why this exists:
# On this machine, electron-builder constantly hits EPERM when renaming
# win-unpacked.tmp -> win-unpacked right after extracting the Electron
# distribution (antivirus real-time scan locks freshly extracted files).
# At that point the staging dir contains ONLY the raw Electron runtime
# (Muse.exe and resources\app are NOT copied yet). Running --prepackaged
# on that half-baked dir produces a broken installer that "installs"
# nothing (seen in the field: no Muse.exe, no shortcuts).
#
# Robust flow used here:
#   1. bump version + vite build
#   2. electron-builder --win dir  (extract raw Electron; rename EPERM expected)
#   3. PowerShell Move-Item takes over .tmp -> win-unpacked
#   4. Manually stage app files into resources\app (dist / electron /
#      package.json / node_modules/jszip), drop default_app.asar,
#      rename electron.exe -> Muse.exe
#  5. electron-builder --win nsis --prepackaged to emit the installer

param(
  [ValidateSet('minor', 'patch')]
  [string]$ReleaseType = 'minor'
)

$ErrorActionPreference = 'Stop'
Set-Location (Resolve-Path "$PSScriptRoot\..")

Write-Host "[1/5] bump version ($ReleaseType) + vite build..."
node scripts/bump-version.mjs $ReleaseType
if ($LASTEXITCODE -ne 0) { throw 'version bump failed' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'frontend build failed' }

$release = Join-Path (Get-Location) 'release'
if (Test-Path $release) { Remove-Item $release -Recurse -Force }

Write-Host "[2/5] electron-builder --win dir (rename EPERM is expected)..."
try { npx electron-builder --win dir } catch { Write-Host "  (rename EPERM intercepted, taking over)" }

$tmp = Join-Path $release 'win-unpacked.tmp'
$final = Join-Path $release 'win-unpacked'

Write-Host "[3/5] moving staging dir (waiting for AV handle release)..."
$moved = $false
for ($i = 0; $i -lt 10 -and -not $moved; $i++) {
  Start-Sleep -Seconds 3
  if ((Test-Path $tmp) -and -not (Test-Path $final)) {
    try {
      Move-Item $tmp $final -ErrorAction Stop
      $moved = $true
    } catch {
      Write-Host "  retry $($i+1) ..."
    }
  }
}
if (-not (Test-Path $final)) { throw 'win-unpacked not ready, aborting build' }

Write-Host "[4/5] staging app files into resources\app ..."
$res = Join-Path $final 'resources'
$appDir = Join-Path $res 'app'
New-Item -ItemType Directory -Path $appDir -Force | Out-Null
Copy-Item 'dist' (Join-Path $appDir 'dist') -Recurse
Copy-Item 'electron' (Join-Path $appDir 'electron') -Recurse
Copy-Item 'package.json' (Join-Path $appDir 'package.json')
node scripts/stage-runtime-deps.cjs $appDir
if ($LASTEXITCODE -ne 0) { throw 'runtime dependency staging failed' }
@"
provider: github
owner: Pecojamm
repo: muse-creative-library
updaterCacheDirName: muse-creative-library-updater
"@ | Set-Content -LiteralPath (Join-Path $res 'app-update.yml') -Encoding utf8

$defAsar = Join-Path $res 'default_app.asar'
if (Test-Path $defAsar) { Remove-Item $defAsar -Force }
$museExe = Join-Path $final 'Muse.exe'
if (Test-Path (Join-Path $final 'electron.exe')) {
  Move-Item (Join-Path $final 'electron.exe') $museExe
}

# Embed exe icon + version info via rcedit.
# (electron-builder's normal pack step does this, but we took over manually after the
#  AV-induced rename EPERM, so we must do it ourselves — otherwise Muse.exe keeps the
#  default Electron icon and desktop/start-menu shortcuts show the wrong icon.
#  rcedit ships with electron-winstaller's vendor dir in this project.)
$rcedit = Join-Path (Get-Location) 'node_modules/electron-winstaller/vendor/rcedit.exe'
$icon = Join-Path (Get-Location) 'public/favicon.ico'
if ((Test-Path $rcedit) -and (Test-Path $icon) -and (Test-Path $museExe)) {
  $pkg = Get-Content 'package.json' -Raw | ConvertFrom-Json
  & $rcedit $museExe --set-icon $icon `
    --set-version-string 'ProductName' 'Muse' `
    --set-version-string 'FileDescription' 'Muse Creative Library' `
    --set-version-string 'CompanyName' 'PecoXu' `
    --set-file-version $pkg.version `
    --set-product-version $pkg.version | Out-Null
  if ($LASTEXITCODE -eq 0) { Write-Host "  exe icon embedded (rcedit ok)" } else { Write-Host "  WARN: rcedit exit $LASTEXITCODE" }
} else {
  Write-Host "  WARN: rcedit/icon not found, exe icon NOT embedded"
}

Write-Host "[5/5] building NSIS installer..."
npx electron-builder --win nsis --prepackaged $final

Write-Host "build done, artifacts:"
Get-ChildItem $release -Filter '*.exe' | Select-Object Name, Length
