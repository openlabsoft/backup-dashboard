# Whether other devices get through the firewall of Windows to the dashboard (look), or lets them through (open).
# Tells in the file $Say, which src/lib/firewall.ts reads. Only that one port is opened. On a network that is public only devices of the same network get in.
param([ValidateSet("look", "open")][string]$Do, [int]$Port, [string]$Node, [string]$Say, [switch]$Far)
$ErrorActionPreference = "Stop"
# Far: the port for phones alone, which the router lets in from the internet.
$name = if ($Far) { "Backup Dashboard phones" } else { "Backup Dashboard" }
$from = if ($Far) { @("*") } else { @("*", "LocalSubnet") }
function Tell($what) { [IO.File]::WriteAllText($Say, (@{ is = $what } | ConvertTo-Json)) }
$firewall = New-Object -ComObject HNetCfg.FwPolicy2

function Test-Ports([string]$ports) {
  if (-not $ports -or $ports -eq "*") { return $true }
  foreach ($one in $ports -split ",") {
    $from, $to = $one.Trim() -split "-"
    if ($from -match "^\d+$" -and $Port -ge [int]$from -and $Port -le [int]$(if ($to) { $to } else { $from })) { return $true }
  }
  $false
}
# The rules for what comes in to this program at this port.
function Get-Ours {
  foreach ($rule in $firewall.Rules) {
    if (-not $rule.Enabled -or $rule.Direction -ne 1 -or $rule.Protocol -notin 6, 256 -or $rule.serviceName) { continue }
    if ($rule.LocalAppPackageId -or $rule.LocalUserOwner -or $rule.InterfaceTypes -ne "All") { continue } # for apps from the store, one account or one kind of network
    if ($rule.ApplicationName -and [Environment]::ExpandEnvironmentVariables($rule.ApplicationName) -ne $Node) { continue }
    if (Test-Ports $rule.LocalPorts) { $rule }
  }
}
function Get-State {
  $ours = @(Get-Ours)
  foreach ($kind in 1, 2, 4) {
    if (-not ($firewall.CurrentProfileTypes -band $kind) -or -not $firewall.FirewallEnabled($kind)) { continue }
    if ($firewall.BlockAllInboundTraffic($kind)) { return "closed" }
    $here = @($ours | Where-Object { $_.Profiles -band $kind })
    if ($here | Where-Object { $_.Action -eq 0 -and $_.RemoteAddresses -eq "*" }) { return "closed" } # comes before what is allowed
    $allowed = $here | Where-Object { $_.Action -eq 1 -and $_.RemoteAddresses -in $from }
    if (-not $allowed -and $firewall.DefaultInboundAction($kind) -ne 1) { return "closed" }
  }
  "open"
}

if ($Do -eq "look") { Tell (Get-State); exit }

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  # Windows asks for permission, then the same script goes on.
  try { Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Do open -Port $Port -Node `"$Node`" -Say `"$Say`"$(if ($Far) { ' -Far' })" }
  catch { Tell "refused" }
  exit
}
try {
  # Windows makes such a rule for this program when somebody said no to its question at the first start. Without it everything but the port stays closed as before.
  foreach ($rule in @(Get-Ours)) { if ($rule.Action -eq 0) { $rule.Enabled = $false } }
  Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Domain, Private | Out-Null
  New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Public -RemoteAddress $(if ($Far) { "Any" } else { "LocalSubnet" }) | Out-Null
  $firewall = New-Object -ComObject HNetCfg.FwPolicy2
  Tell (Get-State)
} catch { Tell "failed: $($_.Exception.Message)" }
