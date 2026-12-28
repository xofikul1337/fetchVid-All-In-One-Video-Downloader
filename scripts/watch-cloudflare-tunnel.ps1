$ErrorActionPreference = "Continue"

$repoRoot = Split-Path -Parent $PSScriptRoot
$startScript = Join-Path $PSScriptRoot "start-cloudflare-tunnel.ps1"
$logsDir = Join-Path $repoRoot "logs"
$watchLog = Join-Path $logsDir "watch-cloudflare-tunnel.log"
$powerShellPath = Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\powershell.exe"

New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

# Keep the watchdog log small: only the last 500 lines.
if (Test-Path $watchLog) {
    $tail = Get-Content $watchLog -Tail 500
    Set-Content -Path $watchLog -Value $tail -Encoding utf8
}

function Write-WatchLog {
    param([string]$Message)
    Add-Content -Path $watchLog -Value "$(Get-Date -Format s) $Message"
}

Write-WatchLog "cloudflare tunnel watchdog started"

while ($true) {
    $tunnel = Get-CimInstance Win32_Process -Filter "name='cloudflared.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*127.0.0.1:3000*" } |
        Select-Object -First 1

    if (-not $tunnel) {
        Write-WatchLog "cloudflared is not running; starting tunnel"
        Start-Process `
            -FilePath $powerShellPath `
            -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$startScript`"" `
            -WorkingDirectory $repoRoot `
            -WindowStyle Hidden
    }

    Start-Sleep -Seconds 30
}
