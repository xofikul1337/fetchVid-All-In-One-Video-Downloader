$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $repoRoot "backend"
$pythonPath = Join-Path $backendDir ".venv\Scripts\python.exe"
$requirementsPath = Join-Path $backendDir "requirements.txt"

# Some Windows software sets PYTHONHOME globally, which breaks virtualenv Python.
$env:PYTHONHOME = $null
$env:PYTHONPATH = $null
# Don't let pip keep a download cache on this PC.
$env:PIP_NO_CACHE_DIR = "1"

function Test-TcpPort {
    param(
        [int]$Port
    )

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

function Get-PortCommandLine {
    param([int]$Port)

    $match = netstat -ano -p tcp | Select-String -Pattern "^\s*TCP\s+\S+:$Port\s+\S+\s+LISTENING\s+(\d+)" | Select-Object -First 1
    if (-not $match) {
        return ""
    }

    $processId = [int]$match.Matches[0].Groups[1].Value
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction SilentlyContinue
    if (-not $process) {
        return ""
    }

    return $process.CommandLine
}

function New-BackendVirtualEnv {
    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) {
        foreach ($version in @("3.12", "3.13", "3.11")) {
            & $pyLauncher.Source "-$version" -m venv .venv
            if ($LASTEXITCODE -eq 0) {
                return
            }
        }
    }

    $python = Get-Command python -ErrorAction SilentlyContinue
    if ($python) {
        & $python.Source -m venv .venv
        if ($LASTEXITCODE -eq 0) {
            return
        }
    }

    throw "Compatible Python was not found. Install Python 3.11, 3.12, or 3.13 and try again."
}

function Test-PythonWorks {
    param([string]$Path)

    if (-not (Test-Path $Path)) {
        return $false
    }

    try {
        $versionText = & $Path -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
        if ($LASTEXITCODE -ne 0) {
            return $false
        }

        $version = [version]$versionText
        return $version -ge [version]"3.11" -and $version -lt [version]"3.14"
    } catch {
        return $false
    }
}

function Add-FFmpegToPath {
    if (Get-Command ffmpeg -ErrorAction SilentlyContinue) {
        return
    }

    $wingetPackagesDir = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
    if (-not (Test-Path $wingetPackagesDir)) {
        return
    }

    $ffmpeg = Get-ChildItem $wingetPackagesDir -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $ffmpeg) {
        return
    }

    $ffmpegDir = $ffmpeg.Directory.FullName
    $env:PATH = "$ffmpegDir;$env:PATH"
}

if (Test-TcpPort -Port 8000) {
    $commandLine = Get-PortCommandLine -Port 8000
    if ($commandLine -and $commandLine.Contains($backendDir)) {
        exit 0
    }

    throw "Port 8000 is already in use. Stop the existing process or change the backend/frontend ports before starting this project."
}

Set-Location $backendDir
Add-FFmpegToPath

if (-not (Test-PythonWorks -Path $pythonPath)) {
    New-BackendVirtualEnv
}

& $pythonPath -m pip install --upgrade pip
& $pythonPath -m pip install -r $requirementsPath

& $pythonPath -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --no-access-log
