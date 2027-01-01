import os from "node:os";
import { gzipSync } from "node:zlib";
import { exec } from "./exec";
import { windows } from "./platform";

// Sends files and folders to the Recycle Bin of Windows. Never deletes for good: what Windows would not keep there is left where it is.
// As a program of the system it would be the bin of the system, which nobody sees. Then the person who is signed in does it, by a task that runs once, as in owner-fetch.ts.
const CODE = String.raw`using System; using System.Runtime.InteropServices;
public static class Bin {
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IShellItem {}
  [ComImport, Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISink {
    [PreserveSig] int A(); [PreserveSig] int B(int h); [PreserveSig] int C(uint f, IntPtr a, IntPtr n); [PreserveSig] int D(uint f, IntPtr a, IntPtr n, int h, IntPtr c);
    [PreserveSig] int E(uint f, IntPtr a, IntPtr d, IntPtr n); [PreserveSig] int F(uint f, IntPtr a, IntPtr d, IntPtr n, int h, IntPtr c);
    [PreserveSig] int G(uint f, IntPtr a, IntPtr d, IntPtr n); [PreserveSig] int H(uint f, IntPtr a, IntPtr d, IntPtr n, int h, IntPtr c);
    [PreserveSig] int PreDelete(uint f, IntPtr a); [PreserveSig] int PostDelete(uint f, IntPtr a, int h, IntPtr c);
    [PreserveSig] int I(uint f, IntPtr d, IntPtr n); [PreserveSig] int J(uint f, IntPtr d, IntPtr n, IntPtr t, uint at, int h, IntPtr c);
    [PreserveSig] int K(uint a, uint b); [PreserveSig] int L(); [PreserveSig] int M(); [PreserveSig] int N();
  }
  [ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IOperation {
    uint Advise(ISink s); void A(uint c); void Flags(uint f); void B(IntPtr m); void C(IntPtr d); void D(IntPtr p); void E(IntPtr w); void F(IShellItem i); void G(IntPtr i);
    void H(IShellItem i, IntPtr n, IntPtr s); void I(IntPtr i, IntPtr n); void J(IShellItem i, IShellItem d, IntPtr n, IntPtr s); void K(IntPtr i, IShellItem d);
    void L(IShellItem i, IShellItem d, IntPtr n, IntPtr s); void M(IntPtr i, IShellItem d); void Delete(IShellItem i, IntPtr s); void N(IntPtr i); uint O(IShellItem d, uint a, IntPtr n, IntPtr t, IntPtr s);
    [PreserveSig] int Perform();
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string path, IntPtr bind, [MarshalAs(UnmanagedType.LPStruct)] Guid id, out IShellItem item);
  class Sink : ISink {
    public int A() { return 0; } public int B(int h) { return 0; } public int C(uint f, IntPtr a, IntPtr n) { return 0; } public int D(uint f, IntPtr a, IntPtr n, int h, IntPtr c) { return 0; }
    public int E(uint f, IntPtr a, IntPtr d, IntPtr n) { return 0; } public int F(uint f, IntPtr a, IntPtr d, IntPtr n, int h, IntPtr c) { return 0; }
    public int G(uint f, IntPtr a, IntPtr d, IntPtr n) { return 0; } public int H(uint f, IntPtr a, IntPtr d, IntPtr n, int h, IntPtr c) { return 0; }
    public int PreDelete(uint f, IntPtr a) { return (f & 0x80) != 0 ? 0 : unchecked((int)0x80004004); } public int PostDelete(uint f, IntPtr a, int h, IntPtr c) { return 0; }
    public int I(uint f, IntPtr d, IntPtr n) { return 0; } public int J(uint f, IntPtr d, IntPtr n, IntPtr t, uint at, int h, IntPtr c) { return 0; }
    public int K(uint a, uint b) { return 0; } public int L() { return 0; } public int M() { return 0; } public int N() { return 0; }
  }
  public static void Put(string path) {
    try {
      IShellItem item; SHCreateItemFromParsingName(path, IntPtr.Zero, new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), out item);
      var op = (IOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3ad05575-8857-4850-9277-11b85bdb8e09")));
      op.Flags(0x184654); op.Advise(new Sink()); op.Delete(item, IntPtr.Zero); op.Perform();
    } catch (Exception) {}
  }
}`; // 0x80: Windows says before each that it will keep it in the bin; 0x184654: without any window, and only as far as it can be undone

const pack = (text: string) => gzipSync(text).toString("base64");
// Nothing in it may be taken for something else by a task: no percent sign and no $( there.
const order = (paths: string[]) => `function U([string]$t){$m=[IO.MemoryStream]::new([Convert]::FromBase64String($t));$z=[IO.Compression.GZipStream]::new($m,[IO.Compression.CompressionMode]::Decompress);[IO.StreamReader]::new($z,[Text.Encoding]::UTF8).ReadToEnd()};$c=U '${pack(CODE)}';Add-Type -TypeDefinition $c;$l=U '${pack(paths.join("\n"))}';foreach($p in $l.Split([char]10)){[Bin]::Put($p)}`;
const asPerson = (work: string) => String.raw`
$ErrorActionPreference = 'Stop'
$who = Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" | Where-Object SessionId -gt 0 | ForEach-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid } | Where-Object { $_ -match '^S-1-(5-21|12-1)-' } | Select-Object -First 1
if (!$who) { exit 1 }
$service = New-Object -ComObject Schedule.Service
$service.Connect()
$folder = $service.GetFolder('\')
$name = 'BackupDashboardBin-' + [Guid]::NewGuid().ToString('N')
$task = $service.NewTask(0)
$task.Principal.UserId = $who
$task.Principal.LogonType = 3 # only while that person is signed in, never a stored password
$task.Principal.RunLevel = 0
$task.Settings.DisallowStartIfOnBatteries = $false
$task.Settings.StopIfGoingOnBatteries = $false
$task.Settings.ExecutionTimeLimit = 'PT10M'
$action = $task.Actions.Create(0)
$action.Path = Join-Path ([Environment]::SystemDirectory) 'conhost.exe'
$action.Arguments = '--headless "' + (Join-Path $PSHOME 'powershell.exe') + '" -NoProfile -NonInteractive -STA -Command "${work.replaceAll("'", "''")}"'
$registered = $null
try {
  $registered = $folder.RegisterTaskDefinition($name, $task, 2, $who, $null, 3)
  $run = $registered.Run($null)
  $until = [DateTime]::UtcNow.AddMinutes(10)
  while ($registered.GetInstances(0).Count -gt 0) { if ([DateTime]::UtcNow -ge $until) { $run.Stop(); break }; Start-Sleep -Milliseconds 150 }
} finally { if ($registered) { $folder.DeleteTask($name, 0) } }
`;
// As a variable, as it is too long for some command lines and has signs of all kinds.
const shell = (text: string) => exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", "& ([ScriptBlock]::Create($env:BACKUP_BIN_WORK))"], { env: { ...process.env, BACKUP_BIN_WORK: text }, timeout: 11 * 60_000 });
const isSystem = () => { const { username } = os.userInfo(); return username.toUpperCase() === "SYSTEM" || username.endsWith("$"); };

const KEEP = 60_000;
let disks: { at: number; work: Promise<Set<string>> } | undefined;
async function looked() {
  const { code, output } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[IO.DriveInfo]::GetDrives() | Where-Object DriveType -eq 'Fixed' | ForEach-Object Name; if (Get-Process explorer -ErrorAction SilentlyContinue) { 'someone' }"], { timeout: 20_000 });
  const words = new Set(code ? [] : output.split(/\r?\n/).map((one) => one.trim().toUpperCase()));
  return isSystem() && !words.has("SOMEONE") ? new Set<string>() : words;
}
// Only a fixed disk of Windows has a bin.
export async function hasBin(at: string): Promise<boolean> {
  if (!windows || !/^[a-z]:\\/i.test(at)) return false;
  if (!disks || Date.now() - disks.at > KEEP) disks = { at: Date.now(), work: looked().catch(() => new Set<string>()) };
  return (await disks.work).has(at.slice(0, 3).toUpperCase());
}
const ROOM = 6000; // letters of paths for one command line
// Whether they are gone has to be looked at afterwards.
export async function recycle(paths: string[], person = isSystem()) {
  const parts: string[][] = [[]];
  let size = 0;
  for (const one of paths) {
    if (size && size + one.length > ROOM) { parts.push([]); size = 0; }
    parts.at(-1)!.push(one);
    size += one.length;
  }
  for (const some of parts) await shell(person ? asPerson(order(some)) : order(some));
}
