param(
    [switch]$AtStartup
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$backendScript = Join-Path $PSScriptRoot "start-backend.ps1"
$frontendScript = Join-Path $PSScriptRoot "start-frontend.ps1"
$powerShellPath = Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\powershell.exe"

$backendTaskName = "fetchVid Backend"
$frontendTaskName = "fetchVid Frontend"

if ($AtStartup) {
    $trigger = New-ScheduledTaskTrigger -AtStartup
} else {
    $trigger = New-ScheduledTaskTrigger -AtLogOn
}

$frontendTrigger = $trigger
if ($AtStartup) {
    $frontendTrigger.Delay = "PT20S"
}

$backendAction = New-ScheduledTaskAction `
    -Execute $powerShellPath `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$backendScript`""

$frontendAction = New-ScheduledTaskAction `
    -Execute $powerShellPath `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$frontendScript`""

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

if ($AtStartup) {
    $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
} else {
    $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
}

foreach ($taskName in @($backendTaskName, $frontendTaskName)) {
    try {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
    } catch {
    }
}

Register-ScheduledTask `
    -TaskName $backendTaskName `
    -Action $backendAction `
    -Trigger $trigger `
    -Settings $settings `
    -Principal $principal | Out-Null

Register-ScheduledTask `
    -TaskName $frontendTaskName `
    -Action $frontendAction `
    -Trigger $frontendTrigger `
    -Settings $settings `
    -Principal $principal | Out-Null

Write-Host "Startup tasks created."
Write-Host "Backend task: $backendTaskName"
Write-Host "Frontend task: $frontendTaskName"
Write-Host "Repo root: $repoRoot"
if ($AtStartup) {
    Write-Host "Trigger: At startup (SYSTEM account)"
} else {
    Write-Host "Trigger: At logon"
}
