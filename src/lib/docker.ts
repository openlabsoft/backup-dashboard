import { existsSync, readdirSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { exec } from "./exec";
import { system, windows } from "./platform";
import { dataDir } from "./store";

export const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

// Docker on this PC. On Windows it can also be installed only inside of WSL, the Linux in there, without a program of its own for Windows.
const USUAL = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "resources", "bin", "docker.exe");
const OWN = path.join("AppData", "Local", "Programs", "DockerDesktop", "resources", "bin", "docker.exe"); // in the folder of a person: installed for that account alone
const MAC = ["/usr/local/bin/docker", "/opt/homebrew/bin/docker", "/Applications/Docker.app/Contents/Resources/bin/docker"];
const WSL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "wsl.exe");
function find(): { file: string; inside?: true; env?: NodeJS.ProcessEnv } {
  if (!windows) { // installed after this program was started, or not known to it: on a Mac only the terminal is told where it is
    const known = (process.env.PATH ?? "").split(path.delimiter).some((dir) => dir && existsSync(path.join(dir, "docker")));
    return { file: (!known && system === "mac" && MAC.find((at) => existsSync(at))) || "docker" };
  }
  if ((process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).some((dir) => dir && existsSync(path.join(dir, "docker.exe")))) return { file: "docker" };
  if (existsSync(USUAL)) return { file: USUAL }; // installed after this program was started
  const mine = process.env.USERPROFILE && path.join(process.env.USERPROFILE, OWN);
  if (mine && existsSync(mine)) return { file: mine };
  if (borrowed && existsSync(borrowed)) return { file: borrowed, env: { ...pipe() } };
  return existsSync(WSL) ? { file: WSL, inside: true } : { file: "docker" };
}

// Started with the computer, this program runs as the system, and finds nothing that a person installed only for the own account. What lies in the folder of a person is not simply run with the rights of the system, since that person could put anything there:
// a copy is taken to where only this program writes, and used when it bears the signature of its maker. True: there is a Docker of somebody that cannot be used like this.
let borrowed: string | undefined;
export const dockersOf = (users: string) => { try { return readdirSync(users).map((who) => path.join(users, who, OWN)).filter((at) => existsSync(at)); } catch { return []; } };
export async function borrowDocker(): Promise<boolean> {
  if (!windows || (borrowed && existsSync(borrowed))) return false;
  const had = find();
  if (!had.inside && had.file !== "docker") return false;
  if (!had.inside && (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).some((dir) => dir && existsSync(path.join(dir, "docker.exe")))) return false;
  const all = dockersOf(path.join(process.env.SystemDrive ?? "C:", path.sep, "Users"));
  for (const from of all) {
    const copy = path.join(dataDir, "docker-cli", "docker.exe");
    try {
      await fs.mkdir(path.dirname(copy), { recursive: true });
      await fs.copyFile(from, copy);
      if (await signedBy(copy, "Docker Inc")) { borrowed = copy; return false; }
      await fs.rm(copy, { force: true });
    } catch { /* it is in use or may not be read */ }
  }
  return all.length > 0;
}
export async function signedBy(file: string, maker: string) {
  const { code, output } = await exec(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", "$s = Get-AuthenticodeSignature -LiteralPath $env:SIGNED_FILE; \"$($s.Status)|$($s.SignerCertificate.Subject)\""], { timeout: 60_000, env: { ...process.env, SIGNED_FILE: file } });
  const [status, whose = ""] = output.trim().split("\n").at(-1)!.split("|");
  return code === 0 && status === "Valid" && `${whose.replaceAll('"', "").trim()},`.includes(` O=${maker},`);
}
// Without the settings of that person the program asks at the usual place only, which is not always there.
function pipe(): NodeJS.ProcessEnv {
  try { const all = readdirSync("\\\\.\\pipe\\"); return all.includes("docker_engine") || !all.includes("dockerDesktopLinuxEngine") ? {} : { DOCKER_HOST: "npipe:////./pipe/dockerDesktopLinuxEngine" }; } catch { return {}; }
}
export const inWsl = () => !!find().inside;

// The command for these arguments. Quotes and signs do not get through to WSL unharmed, so they go there as letters and digits only, and are read there by bash. `names`: what it needs from the environment.
export function docker(args: string[], names: string[] = []): { file: string; args: string[]; env?: NodeJS.ProcessEnv } {
  const { file, inside, env } = find();
  if (!inside) return { file, args, ...(env && { env }) };
  const line = Buffer.from(`exec ${["docker", ...args].map(quote).join(" ")}\n`).toString("base64");
  return { file, args: ["-u", "root", "-e", "bash", "-c", `. <(echo ${line}|base64 -d)`], env: { WSL_UTF8: "1", ...(names.length && { WSLENV: [process.env.WSLENV, ...names].filter(Boolean).join(":") }) } };
}
