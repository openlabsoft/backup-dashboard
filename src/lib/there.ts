import { exec } from "./exec";
import { quote } from "./docker";
import type { Job, System } from "./types";

// Another computer, reached over SSH: Linux, a Mac or Windows. What a command has to look like there.
type Reach = Pick<Job, "via" | "host" | "port" | "keyFile">;

// Never asks anything: signing in works with a key, and the account may use sudo without a password. On Windows it is an administrator.
export const reach = (r: Reach) => ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=30", "-o", "StrictHostKeyChecking=accept-new", ...(r.port ? ["-p", String(r.port)] : []), ...(r.keyFile ? ["-i", r.keyFile] : []), "--", r.host!];

// Inside of a container it is always Linux.
export const inBox = (job: Job): Reach => (job.container ? { via: "docker" } : job);

const known = new Map<string, System>();
const key = (r: Reach) => `${r.host} ${r.port ?? ""}`;
export const systemThere = (r: Reach): System => (r.via === "ssh" && known.get(key(r))) || "linux";
export const winThere = (r: Reach) => systemThere(r) === "windows";

// Asks once what it is. Has to be done before a command for it is put together. Gives back what went wrong when it cannot be reached.
export async function meet(r: Reach): Promise<string | undefined> {
  if (r.via !== "ssh" || known.has(key(r))) return;
  let said = "";
  // The first is understood by sh and by cmd.exe, the second by PowerShell, whichever answers there.
  for (const line of ["uname -s || echo %OS%", "echo $env:OS"]) {
    const { code, output } = await exec("ssh", [...reach(r), line]);
    said = output;
    if (code === 255 || code === -1) return output;
    const system = /Windows_NT|^(MINGW|MSYS|CYGWIN)/m.test(output) ? "windows" : /^Darwin/m.test(output) ? "mac" : /^(Linux|FreeBSD)/m.test(output) ? "linux" : undefined;
    if (system) { known.set(key(r), system); return; }
  }
  return `운영체제를 알 수 없음. ${said.trim().slice(-200)}`;
}

// Homebrew and Docker Desktop are outside of the places that sudo looks in on a Mac.
const MAC = "PATH=/opt/homebrew/bin:/usr/local/bin:/Applications/Docker.app/Contents/Resources/bin:/usr/bin:/bin:/usr/sbin:/sbin";
export const sudo = (r: Reach, user?: string) => ["sudo", "-n", ...(user ? ["-u", user] : []), ...(systemThere(r) === "mac" ? ["env", MAC] : [])];
export const unixLine = (words: string[]) => words.map(quote).join(" ");

// ---- Windows

// A script for PowerShell instead of a program: it finds the words in $args.
const SCRIPT = "\0powershell";
export const ps = (script: string, ...words: string[]) => [SCRIPT, script, ...words];

const literal = (s: string) => `'${s.replace(/['\u2018-\u201b]/g, "$&$&")}'`;
// A program is started with one text for all of its words, put together here: PowerShell 5 breaks some of those with quotation marks.
const word = (s: string) => (s !== "" && !/[\s"]/.test(s) ? s : `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`);
const START = "$p=New-Object Diagnostics.ProcessStartInfo";
export type Set = { secret?: string; env?: Record<string, string> }; // secret: the name of what comes as the first line of the input
export function windowsLine([file, ...args]: string[], { secret, env = {} }: Set = {}): string {
  const script = [
    "$ProgressPreference='SilentlyContinue';$u=New-Object Text.UTF8Encoding $false;[Console]::InputEncoding=$u;[Console]::OutputEncoding=$u",
    ...Object.entries(env).map(([k, v]) => `$env:${k}=${literal(v)}`),
    // Read letter by letter: what follows is for the program.
    ...(secret ? [`$i=[Console]::OpenStandardInput();$b=New-Object Collections.Generic.List[byte];while(($c=$i.ReadByte()) -ge 0 -and $c -ne 10){$b.Add($c)};$env:${secret}=$u.GetString($b.ToArray())`] : []),
    file === SCRIPT ? `$ErrorActionPreference='Stop';try{& {${args[0]}} ${args.slice(1).map(literal).join(" ")}}catch{[Console]::Error.WriteLine($_.Exception.Message);exit 1};exit 0`
      : `${START};$p.FileName=${literal(file)};$p.Arguments=${literal(args.map(word).join(" "))};$p.UseShellExecute=$false;try{$x=[Diagnostics.Process]::Start($p)}catch{[Console]::Error.WriteLine($_.Exception.InnerException.Message);exit 127};$x.WaitForExit();exit $x.ExitCode`,
  ].join("\n");
  return `powershell.exe -NoProfile -NonInteractive -InputFormat None -OutputFormat Text -EncodedCommand ${Buffer.from(script, "utf16le").toString("base64")}`;
}

// ---- Services

const LAUNCHD = `u=\${SUDO_USER:-root}; h=$(dscl . -read "/Users/$u" NFSHomeDirectory | cut -d" " -f2); f=/Library/LaunchDaemons/$2.plist; d=system
[ -f "$f" ] || { f=$h/Library/LaunchAgents/$2.plist; d=gui/$(id -u "$u"); }
[ -f "$f" ] || { echo "no service $2" >&2; exit 4; }
case $1 in
stop) launchctl bootout "$d/$2"; n=0; while launchctl print "$d/$2" >/dev/null 2>&1; do n=$((n+1)); [ $n -gt 120 ] && exit 5; sleep 1; done;;
start) launchctl print "$d/$2" >/dev/null 2>&1 && launchctl kickstart "$d/$2" || launchctl bootstrap "$d" "$f";;
state) launchctl print "$d/$2" 2>/dev/null | grep -q "state = running" && echo active || echo off;;
esac`;
const SERVICE = `$s=Get-Service -Name $args[1]; switch($args[0]){ stop { Stop-Service $s -Force; $s.WaitForStatus('Stopped','00:02:00') } start { Start-Service $s } state { if($s.Status -eq 'Running'){'active'}else{'off'} } }`;
// look: whether it is there. state: prints "active" while it runs.
export function service(r: Reach, what: "look" | "stop" | "start" | "state", name: string): string[] {
  if (winThere(r)) return ps(SERVICE, what, name);
  if (systemThere(r) === "mac") return ["sh", "-c", LAUNCHD, "sh", what, name];
  return ["systemctl", { look: "cat", state: "is-active", stop: "stop", start: "start" }[what], name];
}

// ---- Files

export const isFile = (r: Reach, at: string) => (winThere(r) ? ps("if(!(Test-Path -LiteralPath $args[0] -PathType Leaf)){exit 1}", at) : ["test", "-f", at]);
export const isFolder = (r: Reach, at: string) => (winThere(r) ? ps("if(!(Test-Path -LiteralPath $args[0] -PathType Container)){exit 1}", at) : ["test", "-d", at]);
export const cat = (r: Reach, at: string) => (winThere(r) ? ps("$s=[IO.File]::OpenRead($args[0]);$o=[Console]::OpenStandardOutput();$s.CopyTo($o,1048576);$o.Flush();$s.Close()", at) : ["cat", at]);
export const SUM = "if command -v sha256sum >/dev/null; then sha256sum; else shasum -a 256; fi";
export const sumOf = (r: Reach, at: string) => (winThere(r) ? ps("(Get-FileHash -LiteralPath $args[0] -Algorithm SHA256).Hash.ToLower()", at) : ["sh", "-c", `${SUM} < "$1"`, "sh", at]);
export const list = (r: Reach, at: string) => (winThere(r) ? ps("Get-ChildItem -LiteralPath $args[0] -Name", at) : ["ls", at]);
// Only files whose name begins like this.
export const drop = (r: Reach, at: string, begin: string) => (winThere(r)
  ? ps("$n=$args[1];Get-ChildItem -LiteralPath $args[0] -File | Where-Object { $_.Name.StartsWith($n) } | Remove-Item -Force", at, begin)
  : ["sh", "-c", 'find "$1" -maxdepth 1 -name "$2*" -type f -exec rm -f {} +', "sh", at, begin]);
export const dropFolder = (r: Reach, at: string) => (winThere(r) ? ps("if(Test-Path -LiteralPath $args[0]){Remove-Item -LiteralPath $args[0] -Recurse -Force}", at) : ["rm", "-rf", at]);
// Windows has a tar of its own since 2018. That of the Mac would add a second file for what belongs to it.
export const tarOf = (r: Reach, at: string, what = ".") => (winThere(r) ? ["tar.exe", "-cf", "-", "-C", at, what] : ["env", "COPYFILE_DISABLE=1", "tar", "-cf", "-", "-C", at, what]);
