$ErrorActionPreference = "Continue"

$repoRoot = Split-Path -Parent $PSScriptRoot
$startScript = Join-Path $PSScriptRoot "start-local.ps1"
$logsDir = Join-Path $repoRoot "logs"
$watchLog = Join-Path $logsDir "watch-local.log"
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

function Test-TcpPort {
    param([int]$Port)

    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $asyncResult = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $connected = $asyncResult.AsyncWaitHandle.WaitOne(500)
        if ($connected -and $client.Connected) {
            $client.EndConnect($asyncResult) | Out-Null
            $client.Close()
            return $true
        }

        $client.Close()
        return $false
    } catch {
        return $false
    }
}

# Some Windows software sets PYTHONHOME globally, which breaks virtualenv Python.
$env:PYTHONHOME = $null
$env:PYTHONPATH = $null

Write-WatchLog "watchdog started"

while ($true) {
    $backendUp = Test-TcpPort -Port 8000
    $frontendUp = Test-TcpPort -Port 3000

    if (-not $backendUp -or -not $frontendUp) {
        Write-WatchLog "service check failed backend=$backendUp frontend=$frontendUp; starting local stack"
        Start-Process `
            -FilePath $powerShellPath `
            -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$startScript`"" `
            -WorkingDirectory $repoRoot `
            -WindowStyle Hidden
    }

    Start-Sleep -Seconds 30
}
