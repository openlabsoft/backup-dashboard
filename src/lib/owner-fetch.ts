// Only a refused version fetch reaches here. The scheduler selects the existing
// session by owner SID. Neither the folder nor the SID is part of the command.
export const ownerFetch = String.raw`
$ErrorActionPreference = 'Stop'
if (-not [Security.Principal.WindowsIdentity]::GetCurrent().IsSystem) { return 'other' }
$root = [Environment]::CurrentDirectory
$owner = (Get-Acl -LiteralPath $root).GetOwner([Security.Principal.SecurityIdentifier]).Value
if ($owner -notmatch '^S-1-(5-21|12-1)-' -or $root.Contains('%') -or $root.Contains('$(')) { exit 1 }

$service = New-Object -ComObject Schedule.Service
$service.Connect()
$folder = $service.GetFolder('\')
$name = 'BackupDashboardFetch-' + [Guid]::NewGuid().ToString('N')
$task = $service.NewTask(0)
$task.Principal.UserId = $owner
$task.Principal.LogonType = 3 # Interactive token only, never a stored password
$task.Principal.RunLevel = 0
$task.Settings.DisallowStartIfOnBatteries = $false
$task.Settings.StopIfGoingOnBatteries = $false
$task.Settings.ExecutionTimeLimit = 'PT1M'
$action = $task.Actions.Create(0)
$action.Path = Join-Path ([Environment]::SystemDirectory) 'conhost.exe'
$shell = Join-Path $PSHOME 'powershell.exe'
$action.WorkingDirectory = $root
# Headless conhost does not forward the child exit code. Only a successful
# fetch signals this one-use event, shared with the owner across sessions.
$signal = 'Global\' + $name
$acl = [Security.AccessControl.EventWaitHandleSecurity]::new()
$acl.AddAccessRule([Security.AccessControl.EventWaitHandleAccessRule]::new([Security.Principal.WindowsIdentity]::GetCurrent().User, 'FullControl', 'Allow'))
$acl.AddAccessRule([Security.AccessControl.EventWaitHandleAccessRule]::new([Security.Principal.SecurityIdentifier]::new($owner), 'Modify', 'Allow'))
$created = $false
$done = [Threading.EventWaitHandle]::new($false, 'ManualReset', $signal, [ref]$created, $acl)
if (!$created) { $done.Dispose(); exit 1 }
$action.Arguments = '--headless "' + $shell + '" -NoProfile -NonInteractive -Command $env:GIT_TERMINAL_PROMPT=0; $env:GCM_INTERACTIVE=''never''; git.exe -C ([Environment]::CurrentDirectory) fetch --quiet; if ($?) { [Threading.EventWaitHandle]::OpenExisting(''' + $signal + ''', ''Modify'').Set() }'

# Create only, no triggers. Never replace or remove an existing task.
$registered = $null
try {
  $registered = $folder.RegisterTaskDefinition($name, $task, 2, $owner, $null, 3)
  $instance = $registered.Run($null)
  if (!$instance) { return }
  $until = [DateTime]::UtcNow.AddMinutes(1)
  while ($registered.GetInstances(0).Count -gt 0) {
    if ([DateTime]::UtcNow -ge $until) { $instance.Stop(); return }
    Start-Sleep -Milliseconds 200
  }
  if ($done.WaitOne(0)) { 'fetched' }
} finally {
  $done.Dispose()
  if ($registered) { $folder.DeleteTask($name, 0) }
}
`;
