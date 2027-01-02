import fs from "node:fs/promises";
import path from "node:path";
import { exec } from "./exec";
import { windows } from "./platform";
import type { Holder, HoldState } from "./restore-types";

// Whether a folder can get another name right now, and which programs keep it from that. Nothing is renamed or written to find out.
// Windows refuses it while anything below the folder is open, however it was opened, a folder that a window or a command line is in included. The folder itself may be open when whoever did that allows it.
// Which programs use a file is known to the system, but that question takes it some 30 ms. So each file is first asked whether anybody has it open at all, which is quick. A program that only runs from the folder is not in the way and is not found by that.
const LOOK = `
using System; using System.Collections.Concurrent; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Threading;
public static class Hold {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFileW(string n, uint a, uint s, IntPtr p, uint d, uint f, IntPtr t);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(IntPtr h, uint c, IntPtr i, int il, IntPtr o, int ol, IntPtr r, IntPtr v);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationFile(IntPtr h, out IO i, IntPtr b, int l, int c);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileExW(string n, int l, out FD d, int o, IntPtr p, int f);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool FindNextFileW(IntPtr h, out FD d);
  [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] struct IO { public IntPtr a, b; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)] struct FD { public uint attr; public long a, b, c; public uint sh, sl, r0, r1; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string alt; }
  static readonly IntPtr NO = new IntPtr(-1);
  public static string Full(string p) { return p.StartsWith("\\\\\\\\") ? "\\\\\\\\?\\\\UNC\\\\" + p.Substring(2) : "\\\\\\\\?\\\\" + p; }
  public static int Try(string p, uint access, uint share) { IntPtr h = CreateFileW(Full(p), access, share, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero); if (h == NO) return Marshal.GetLastWin32Error(); CloseHandle(h); return 0; }
  public static List<int> Pids(string p, IntPtr b, out bool told) {
    var all = new List<int>(); told = true;
    IntPtr h = CreateFileW(Full(p), 0x80, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);
    if (h == NO) return all;
    IO i; int s = NtQueryInformationFile(h, out i, b, 65536, 47); CloseHandle(h);
    if (s != 0) { told = false; return all; }
    for (int k = 0, n = Marshal.ReadInt32(b); k < n; k++) all.Add((int)Marshal.ReadIntPtr(b, IntPtr.Size * (k + 1)).ToInt64());
    return all; }
  // Asks to be told before anybody else opens the file. That is granted at once when nobody has it open, else it says so. Given back right away, and nobody is kept from it meanwhile.
  static int Alone(string p, IntPtr o) {
    IntPtr h = CreateFileW(Full(p), 0x80, 7, IntPtr.Zero, 3, 0x42200000, IntPtr.Zero);
    if (h == NO) return 0;
    for (int k = 0; k < 32; k++) Marshal.WriteByte(o, k, 0);
    int e = DeviceIoControl(h, 0x90008, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, o) ? 0 : Marshal.GetLastWin32Error();
    CloseHandle(h); return e; }
  public static bool Still() { IntPtr o = Marshal.AllocHGlobal(32); try { foreach (string p in Used) if (Try(p, 0x10000, 7) == 32 || Alone(p, o) == 300) return true; return false; } finally { Marshal.FreeHGlobal(o); } }
  static void Crew(ThreadStart work) { var crew = new Thread[Math.Max(2, Math.Min(12, Environment.ProcessorCount / 2))]; for (int t = 0; t < crew.Length; t++) { crew[t] = new Thread(work); crew[t].IsBackground = true; crew[t].Start(); } foreach (var one in crew) one.Join(); }
  // Who uses these, in their order, as long as there is time.
  static void Who(string[] all, int own, DateTime end) {
    int at = -1;
    Crew(delegate() { IntPtr b = Marshal.AllocHGlobal(65536); int k; bool told;
      while ((k = Interlocked.Increment(ref at)) < all.Length) {
        if (DateTime.UtcNow > end) { Part = true; break; }
        foreach (int pid in Pids(all[k], b, out told)) if (pid != own) lock (By) { List<string> its; if (!By.TryGetValue(pid, out its)) By[pid] = its = new List<string>(); if (its.Count < 20) its.Add(all[k]); }
        if (!told) Told = false;
      }
      Marshal.FreeHGlobal(b); }); }
  public static Dictionary<int, List<string>> By; public static List<string> Used; public static bool Part, Told;
  public static void Look(string root, int own, int ms) {
    By = new Dictionary<int, List<string>>(); Used = new List<string>(); Part = false; Told = true;
    var dirs = new ConcurrentQueue<string>(); var seen = new List<string>(); dirs.Enqueue(root); int open = 1; var end = DateTime.UtcNow.AddMilliseconds(ms);
    Crew(delegate() { IntPtr o = Marshal.AllocHGlobal(32); string dir; int n = 0;
      while (Volatile.Read(ref open) > 0) {
        if (!dirs.TryDequeue(out dir)) { Thread.Sleep(1); continue; }
        FD d = new FD(); IntPtr f = Part ? NO : FindFirstFileExW(Full(dir).TrimEnd('\\\\') + "\\\\*", 1, out d, 0, IntPtr.Zero, 2);
        if (f != NO) { do {
          if (d.name == "." || d.name == "..") continue;
          if ((++n & 63) == 0 && DateTime.UtcNow > end) { Part = true; break; }
          string p = dir.TrimEnd('\\\\') + "\\\\" + d.name;
          if ((d.attr & 16) != 0) {
            bool held = Try(p, 0x10000, 7) == 32;
            lock (Used) { seen.Add(p); if (held) Used.Add(p); }
            if ((d.attr & 1024) == 0) { Interlocked.Increment(ref open); dirs.Enqueue(p); }
          } else { int e = Alone(p, o); if (e == 300) lock (Used) Used.Add(p); else if (e != 0 && e != 997) Told = false; }
        } while (FindNextFileW(f, out d)); FindClose(f); }
        Interlocked.Decrement(ref open);
      }
      Marshal.FreeHGlobal(o); });
    Who(Used.ToArray(), own, DateTime.UtcNow.AddSeconds(4));
    // A window that shows a folder lets others do with that one what they like, so only the slow question finds it. What lies higher up comes first.
    var left = new HashSet<string>(Used); var rest = seen.FindAll(delegate(string p) { return !left.Contains(p); });
    var all = rest.ToArray(); var depth = new int[all.Length]; for (int k = 0; k < all.Length; k++) depth[k] = all[k].Split('\\\\').Length;
    Array.Sort(depth, all); Who(all, own, end);
  }
}`;
// What is only open for a moment, as by a virus scanner, is not told: it has to be there a little later too.
const SCRIPT = `
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type $env:BACKUP_LOOK
$ask = $env:BACKUP_HOLD | ConvertFrom-Json; $b = [Runtime.InteropServices.Marshal]::AllocHGlobal(65536); $told = $true
$services = $null; $off = @{}
$all = foreach ($at in $ask.at) {
  $dir = [IO.Directory]::Exists($at); $by = @{}; $state = 'free'; $part = $false
  $up = [Hold]::Try([IO.Path]::GetDirectoryName($at), 4, 7); $self = [Hold]::Try($at, 0x10000, 7)
  if ($self -eq 32) { Start-Sleep -Milliseconds 400; $self = [Hold]::Try($at, 0x10000, 7) }
  if ($up -eq 5 -or $self -eq 5) { $state = 'denied' }
  elseif ($self -eq 32) { $state = 'used'; foreach ($id in [Hold]::Pids($at, $b, [ref]$told)) { if ($id -ne $PID) { $by[$id] = $at } } }
  elseif ($self) { $state = 'unknown' }
  if ($dir -and $state -ne 'denied') {
    [Hold]::Look($at, $PID, $ask.ms); $part = [Hold]::Part
    if (-not [Hold]::Told -and $state -eq 'free') { $state = 'unknown' }
    if ([Hold]::By.Count -or [Hold]::Used.Count) { Start-Sleep -Milliseconds 400 }
    foreach ($id in @([Hold]::By.Keys)) { foreach ($p in [Hold]::By[$id]) { if ([Hold]::Pids($p, $b, [ref]$told) -contains $id) { $state = 'used'; if (-not $by[$id]) { $by[$id] = $p }; break } } }
    if (-not $by.Count -and [Hold]::Still()) { $state = 'used' }
  }
  if ($by.Count -and $null -eq $services) {
    $services = @(Get-CimInstance Win32_Service -Filter 'ProcessId > 0' -ErrorAction SilentlyContinue | Select-Object Name, DisplayName, ProcessId)
    if ($ask.service) {
      foreach ($one in $services) { if ($one.Name -eq $ask.service -or $one.DisplayName -eq $ask.service) { $off[[int]$one.ProcessId] = $true } }
      $tree = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId -ErrorAction SilentlyContinue); do { $n = $off.Count; foreach ($one in $tree) { if ($off[[int]$one.ParentProcessId]) { $off[[int]$one.ProcessId] = $true } } } while ($off.Count -gt $n)
    }
  }
  $who = foreach ($id in $by.Keys) {
    $p = Get-Process -Id $id -ErrorAction SilentlyContinue; $name = ''; $file = ''; $its = @($services | Where-Object ProcessId -eq $id)
    try { $file = [string]$p.Path; if ($file) { $name = [string][Diagnostics.FileVersionInfo]::GetVersionInfo($file).FileDescription } } catch {}
    if ($its.Count) { $name = [string]$its[0].DisplayName }
    [pscustomobject]@{ pid = $id; name = $name.Trim(); program = $(if ($file) { [IO.Path]::GetFileName($file) } else { [string]$p.ProcessName }); at = $by[$id]; off = [bool]$off[$id] }
  }
  [pscustomobject]@{ at = $at; state = $state; part = $part; by = @($who) }
}
ConvertTo-Json @($all) -Depth 5 -Compress
`;

const there = (at: string) => fs.lstat(at).then(() => true, () => false);
async function look(all: string[], service: string, ms: number): Promise<HoldState[]> {
  const puts = [];
  for (const at of new Set(all.map((one) => path.resolve(one)))) if (await there(at)) puts.push(at);
  if (!puts.length) return [];
  // Elsewhere a folder gets another name whoever uses it.
  if (!windows) return Promise.all(puts.map(async (at) => ({ at, state: await fs.access(path.dirname(at), fs.constants.W_OK).then(() => "free" as const, () => "denied" as const), by: [] })));
  const { code, output } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(SCRIPT, "utf16le").toString("base64")], { timeout: ms * puts.length + 60_000, env: { ...process.env, BACKUP_LOOK: LOOK, BACKUP_HOLD: JSON.stringify({ at: puts, service, ms }) } });
  try {
    if (code !== 0) throw new Error(`ended with ${code}: ${output.slice(-500)}`);
    type Said = Omit<HoldState, "by" | "part"> & { part: boolean; by: (Omit<Holder, "off"> & { off: boolean })[] };
    return (JSON.parse(output.split("\n")[0]) as Said[]).map(({ at, state, part, by: its }) => {
      const by = its.map(({ off, ...one }) => ({ ...one, ...(off && { off: true as const }) })).sort((a, b) => Number(!!a.off) - Number(!!b.off) || a.name.localeCompare(b.name));
      return { at, state: state === "used" && by.length && by.every(({ off }) => off) ? "free" : state, by, ...(part && { part: true as const }) };
    });
  } catch (e) {
    console.error("programs in a folder not found out", (e as Error).message);
    return puts.map((at) => ({ at, state: "unknown", by: [] }));
  }
}

// Why they cannot get another name; empty: they can, or it is not known.
export function heldWhy(all: HoldState[]) {
  const no = all.find(({ state }) => state === "denied"), used = all.filter(({ state }) => state === "used");
  if (no) return `권한이 없어 바꿀 수 없음: ${no.at}`;
  if (!used.length) return "";
  const names = [...new Set(used.flatMap(({ by }) => by.filter(({ off }) => !off).map(({ name, program }) => name || program)))].filter(Boolean);
  return `다른 프로그램이 사용 중이라 바꿀 수 없음: ${names.join(", ") || used[0].at}`;
}

// service: it is switched off before the exchange, so what it uses does not matter. ms: how long one folder is looked through; of one with more in it only a part is known.
// Who asks for the same again meanwhile gets the same answer.
const going = new Map<string, Promise<HoldState[]>>();
export function holdersOf(all: string[], service = "", ms = 15_000) {
  const key = JSON.stringify([all, service, ms]), now = going.get(key) ?? look(all, service, ms).finally(() => going.delete(key));
  going.set(key, now);
  return now;
}