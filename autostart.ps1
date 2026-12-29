# Registers (on) or removes (off) a Task Scheduler entry that starts the dashboard with the PC, without anyone signing in.
# With -Say it shows no window of its own: how it went goes into that file, for the settings page of the dashboard.
param([ValidateSet("on", "off")][string]$Do = "on", [string]$Say = "")
$ErrorActionPreference = "Stop"
$name = "Backup dashboard"
function Tell([string]$text, [bool]$ok = $true) {
  if ($Say) { [IO.File]::WriteAllText($Say, (@{ ok = $ok; message = $text } | ConvertTo-Json)) }
  else { Write-Host $text; Read-Host "Enter를 누르면 닫힙니다" | Out-Null }
}

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  # Windows asks for permission, then the same script goes on in a new window.
  $more = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" $Do"
  try {
    if ($Say) { Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList "$more -Say `"$Say`"" }
    else { Start-Process powershell.exe -Verb RunAs -ArgumentList $more }
  } catch { Tell "관리자 권한을 허용하지 않아 아무것도 바꾸지 않았습니다." $false }
  exit
}

try {
  if ($Do -eq "off") {
    if (Get-ScheduledTask -TaskPath "\" -TaskName $name -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskPath "\" -TaskName $name -Confirm:$false -ErrorAction Stop
      Tell "자동 시작을 해제했습니다. 지금 켜져 있는 대시보드는 그대로 둡니다."
    } else { Tell "등록된 자동 시작이 없습니다." }
  } else {
    $node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (-not $node) { throw "Node.js를 찾을 수 없습니다." }
    if (-not (Test-Path (Join-Path $PSScriptRoot "dist\server\main.js"))) { throw "프로그램이 아직 만들어지지 않았습니다. start.cmd로 한 번 켠 뒤에 하세요." }
    $action = New-ScheduledTaskAction -Execute "`"$node`"" -Argument "`"$(Join-Path $PSScriptRoot 'start.mjs')`"" -WorkingDirectory $PSScriptRoot
    $trigger = New-ScheduledTaskTrigger -AtStartup # at once; only the backups wait: see QUIET in src/lib/engine.ts
    # The system account: runs before anyone signs in and may stop and start services.
    $account = New-ScheduledTaskPrincipal -UserId "S-1-5-18" -LogonType ServiceAccount -RunLevel Highest
    # By default Windows ends a task after 3 days, does not run it on battery and gives it low priority.
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -Priority 5
    Register-ScheduledTask -TaskPath "\" -TaskName $name -Action $action -Trigger $trigger -Principal $account -Settings $settings -Force -ErrorAction Stop | Out-Null
    # Everyone on this PC may see it, or else the dashboard cannot tell that it is there.
    $service = New-Object -ComObject Schedule.Service
    $service.Connect()
    $task = $service.GetFolder("\").GetTask($name)
    $task.SetSecurityDescriptor($task.GetSecurityDescriptor(4) + "(A;;GR;;;BU)", 0)
    Tell "등록했습니다. PC가 켜지면 대시보드가 바로 자동으로 켜집니다. 로그인하지 않아도 됩니다. 처음 한 번은 시스템 종료가 아니라 '다시 시작'을 하세요."
  }
} catch { Tell "하지 못했습니다: $($_.Exception.Message)" $false }
