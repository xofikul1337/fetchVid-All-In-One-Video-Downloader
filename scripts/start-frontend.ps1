$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$frontendDir = Join-Path $repoRoot "frontend"
$defaultNpmPath = Join-Path $env:ProgramFiles "nodejs\npm.cmd"
$nodeModulesDir = Join-Path $frontendDir "node_modules"
$nextBuildDir = Join-Path $frontendDir ".next"
$standaloneDir = Join-Path $nextBuildDir "standalone"
$standaloneServer = Join-Path $standaloneDir "server.js"
$sourceStaticDir = Join-Path $nextBuildDir "static"
$targetNextDir = Join-Path $standaloneDir ".next"
$targetStaticDir = Join-Path $targetNextDir "static"
$sourcePublicDir = Join-Path $frontendDir "public"
$targetPublicDir = Join-Path $standaloneDir "public"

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

if (Test-TcpPort -Port 3000) {
    $commandLine = Get-PortCommandLine -Port 3000
    if ($commandLine -and $commandLine.Contains($frontendDir)) {
        exit 0
    }

    throw "Port 3000 is already in use. Stop the existing process or change the frontend port before starting this project."
}

if (Test-Path $defaultNpmPath) {
    $npmCmd = $defaultNpmPath
} else {
    $npmCmd = (Get-Command npm.cmd -ErrorAction Stop).Source
}

Set-Location $frontendDir

if (-not (Test-Path $nodeModulesDir)) {
    & $npmCmd install
}

if (-not (Test-Path $nextBuildDir)) {
    & $npmCmd run build
}

if (-not (Test-Path $standaloneServer)) {
    & $npmCmd run build
}

if (Test-Path $sourceStaticDir) {
    New-Item -ItemType Directory -Force -Path $targetNextDir | Out-Null
    New-Item -ItemType Directory -Force -Path $targetStaticDir | Out-Null
    Copy-Item -Path (Join-Path $sourceStaticDir "*") -Destination $targetStaticDir -Recurse -Force
}

if (Test-Path $sourcePublicDir) {
    New-Item -ItemType Directory -Force -Path $targetPublicDir | Out-Null
    Copy-Item -Path (Join-Path $sourcePublicDir "*") -Destination $targetPublicDir -Recurse -Force
}

Set-Location $standaloneDir
$env:HOSTNAME = "0.0.0.0"
$env:PORT = "3000"
& node server.js
