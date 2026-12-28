$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$backendScript = Join-Path $PSScriptRoot "start-backend.ps1"
$frontendScript = Join-Path $PSScriptRoot "start-frontend.ps1"
$logsDir = Join-Path $repoRoot "logs"
$powerShellPath = Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\powershell.exe"

New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

Start-Process `
    -FilePath $powerShellPath `
    -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$backendScript`"" `
    -WorkingDirectory $repoRoot `
    -RedirectStandardOutput (Join-Path $logsDir "backend.log") `
    -RedirectStandardError (Join-Path $logsDir "backend.err.log") `
    -WindowStyle Hidden

Start-Sleep -Seconds 3

Start-Process `
    -FilePath $powerShellPath `
    -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$frontendScript`"" `
    -WorkingDirectory $repoRoot `
    -RedirectStandardOutput (Join-Path $logsDir "frontend.log") `
    -RedirectStandardError (Join-Path $logsDir "frontend.err.log") `
    -WindowStyle Hidden

Write-Host "Local servers are starting."
Write-Host "Frontend: http://localhost:3000"
Write-Host "Backend health: http://localhost:8000/health"
Write-Host "Logs: $logsDir"
