param([string]$Backups, [string]$To)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
if (-not $Backups) { $Backups = Read-Host 'Folder with the backup zips / 백업 zip이 있는 폴더' }
if (-not $To) { $To = Read-Host 'Empty folder to restore to / 복원할 빈 폴더' }
$Backups = (Resolve-Path -LiteralPath $Backups).ProviderPath
$To = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($To)
if ((Test-Path -LiteralPath $To) -and (Get-ChildItem -LiteralPath $To -Force | Select-Object -First 1)) { throw "Not empty / 비어 있지 않음: $To" }
function Long([string]$p) {
  if ($env:OS -ne 'Windows_NT' -or $p.StartsWith('\\?\')) { return $p }
  if ($p.StartsWith('\\')) { return '\\?\UNC\' + $p.Substring(2) }
  return '\\?\' + $p
}
function Plain([string]$s) {
  if (-not $s.Contains('\')) { return $s }
  return [regex]::Replace($s, '\\(.)', { param($m) switch -CaseSensitive ($m.Groups[1].Value) { 't' { [string][char]9 } 'n' { [string][char]10 } 'r' { [string][char]13 } default { $_ } } })
}
function IdOf([string]$file) {
  $f = [IO.File]::OpenRead($file)
  try {
    if ($f.Length -lt 33) { return '' }
    [void]$f.Seek(-33, [IO.SeekOrigin]::End)
    $b = New-Object byte[] 33; $n = 0
    while ($n -lt 33) { $r = $f.Read($b, $n, 33 - $n); if ($r -le 0) { break }; $n += $r }
    $t = [Text.Encoding]::ASCII.GetString($b)
    if ($t.StartsWith('backup-dashboard:')) { return $t.Substring(17) }
    return ''
  } finally { $f.Dispose() }
}
$need = @{}; $when = @{}; $want = @{}; $folders = New-Object Collections.ArrayList; $total = 0
foreach ($line in [IO.File]::ReadLines((Join-Path $PSScriptRoot 'files.tsv'), [Text.Encoding]::UTF8)) {
  $c = $line.Split([char]9)
  if ($c[0] -ceq 'need') { $need[$c[1]] = $c[2]; $when[$c[1]] = $c[3]; $want[$c[1]] = New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal) }
  elseif ($c[0] -ceq 'D') { [void]$folders.Add((Plain $c[1])) }
  elseif ($c[0] -ceq 'F') { $want[$c[1]][(Plain $c[6])] = $c; $total++ }
}
$zips = @{}
foreach ($f in Get-ChildItem -LiteralPath $Backups -Filter '*.zip' -File) { $id = IdOf $f.FullName; if ($id -and -not $zips.ContainsKey($id)) { $zips[$id] = $f.FullName } }
foreach ($n in $need.Keys) { if (-not $zips.ContainsKey($need[$n])) { throw "Missing backup / 없는 백업: $($when[$n]) ($($need[$n]))" } }
$made = New-Object 'Collections.Generic.HashSet[string]'
function Folder([string]$p) { if ($made.Add($p)) { [void][IO.Directory]::CreateDirectory((Long $p)) } }
Folder $To
$root = $To.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
function Target([string]$name) {
  $p = [IO.Path]::GetFullPath((Long ($root + $name.Replace('/', [string][IO.Path]::DirectorySeparatorChar))))
  if (-not $p.StartsWith((Long $root))) { throw "Bad name: $name" }
  return $p
}
foreach ($d in $folders) { [void][IO.Directory]::CreateDirectory((Target $d)) }
$epoch = New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)
$done = 0; $buffer = New-Object byte[] 1048576
foreach ($n in $need.Keys) {
  $stream = [IO.File]::OpenRead($zips[$need[$n]])
  $zip = New-Object IO.Compression.ZipArchive $stream, ([IO.Compression.ZipArchiveMode]::Read), $false, ([Text.Encoding]::UTF8)
  try {
    $files = $want[$n]
    foreach ($e in $zip.Entries) {
      $c = $null
      if (-not $files.TryGetValue($e.FullName, [ref]$c)) { continue }
      $p = Target $e.FullName
      $from = $e.Open(); $out = [IO.File]::Create($p)
      try { while (($r = $from.Read($buffer, 0, $buffer.Length)) -gt 0) { $out.Write($buffer, 0, $r) } } finally { $out.Dispose(); $from.Dispose() }
      if ((New-Object IO.FileInfo $p).Length -ne [long]$c[2]) { throw "Broken / 깨진 파일: $($e.FullName)" }
      if ([double]$c[3] -gt 0) { [IO.File]::SetLastWriteTimeUtc($p, $epoch.AddMilliseconds([Math]::Floor([double]$c[3]))) }
      [void]$files.Remove($e.FullName); $done++
      if ($done % 200 -eq 0) { Write-Progress -Activity 'Restore' -Status "$done / $total" -PercentComplete (100 * $done / $total) }
    }
    if ($files.Count) { throw "Not in the backup / 백업에 없는 파일: $(@($files.Keys)[0])" }
  } finally { $zip.Dispose() }
}
Write-Output "Done / 완료: $done files, $To"
