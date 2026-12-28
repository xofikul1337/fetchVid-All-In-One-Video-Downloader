$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$logsDir = Join-Path $repoRoot "logs"
$tunnelLog = Join-Path $logsDir "cloudflared.err.log"
$tunnelOut = Join-Path $logsDir "cloudflared.log"
$urlFile = Join-Path $logsDir "cloudflare-public-url.txt"

New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

function Get-CloudflaredPath {
    $command = Get-Command cloudflared.exe -ErrorAction SilentlyContinue
    if ($command) {
        return $command.Source
    }

    $commonPath = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
    if (Test-Path $commonPath) {
        return $commonPath
    }

    throw "cloudflared.exe was not found. Install it with: winget install -e --id Cloudflare.cloudflared"
}

if (Get-CimInstance Win32_Process -Filter "name='cloudflared.exe'" | Where-Object { $_.CommandLine -like "*127.0.0.1:3000*" }) {
    exit 0
}

$cloudflared = Get-CloudflaredPath
Remove-Item -Path $tunnelLog, $tunnelOut -Force -ErrorAction SilentlyContinue

Start-Process `
    -FilePath $cloudflared `
    -ArgumentList "tunnel", "--url", "http://127.0.0.1:3000", "--no-autoupdate" `
    -WorkingDirectory $repoRoot `
    -RedirectStandardOutput $tunnelOut `
    -RedirectStandardError $tunnelLog `
    -WindowStyle Hidden

for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    $logText = ""
    if (Test-Path $tunnelLog) {
        $logText += Get-Content $tunnelLog -Raw
    }
    if (Test-Path $tunnelOut) {
        $logText += Get-Content $tunnelOut -Raw
    }

    $match = [regex]::Match($logText, "https://[a-z0-9-]+\.trycloudflare\.com")
    if ($match.Success) {
        Set-Content -Path $urlFile -Value $match.Value -Encoding ASCII
        Write-Host $match.Value
        exit 0
    }
}

throw "Cloudflare tunnel started, but no public URL was found in logs yet."
