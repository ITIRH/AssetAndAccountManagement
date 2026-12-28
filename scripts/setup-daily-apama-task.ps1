param(
  [string]$CheckTime = "09:00",
  [string]$TaskName = "WASP_WEB_APAMA_Daily_Mailbox_Check"
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$NodePath = (Get-Command node -ErrorAction Stop).Source
$ScriptPath = Join-Path $ProjectRoot "scripts\daily-apama-check.mjs"

if (-not (Test-Path $ScriptPath)) {
  throw "Daily check script not found at $ScriptPath"
}

$Action = New-ScheduledTaskAction `
  -Execute $NodePath `
  -Argument "`"$ScriptPath`"" `
  -WorkingDirectory $ProjectRoot

$Trigger = New-ScheduledTaskTrigger -Daily -At $CheckTime
$Settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "Daily headless check of UNDP APAMA mailbox list for WASP_WEB account history." `
  -Force | Out-Null

Write-Host "Registered Windows Scheduled Task '$TaskName' to run daily at $CheckTime."
Write-Host "Script: $ScriptPath"
Write-Host "You can verify it with: Get-ScheduledTask -TaskName '$TaskName'"
