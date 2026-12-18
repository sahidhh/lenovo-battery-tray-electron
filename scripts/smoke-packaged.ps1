# Run the packaged Windows app with --smoke and fail unless exit code 0 and ok:true in the JSON.
# Usage: pwsh scripts/smoke-packaged.ps1 [-Exe release/win-unpacked/lenovo-battery-tray.exe]
param(
    [string]$Exe = 'release/win-unpacked/lenovo-battery-tray.exe',
    [string]$Out = 'release/smoke-win.json'
)
$ErrorActionPreference = 'Stop'
$exePath = (Resolve-Path $Exe).Path
$outPath = Join-Path (Get-Location) $Out
Remove-Item $outPath -ErrorAction SilentlyContinue
$p = Start-Process -FilePath $exePath -ArgumentList '--smoke', "--smoke-out=$outPath" -Wait -PassThru
Write-Host "exit code: $($p.ExitCode)"
if (-not (Test-Path $outPath)) { throw 'smoke wrote no result file' }
$json = Get-Content $outPath -Raw
Write-Host $json
$r = $json | ConvertFrom-Json
if ($p.ExitCode -ne 0 -or -not $r.ok) { throw "smoke failed (exit $($p.ExitCode), ok=$($r.ok))" }
