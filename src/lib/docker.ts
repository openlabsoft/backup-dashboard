import { existsSync } from "node:fs";
import path from "node:path";
import { windows } from "./platform";

export const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

// Docker on this PC. On Windows it can also be installed only inside of WSL, the Linux in there, without a program of its own for Windows.
const USUAL = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "resources", "bin", "docker.exe");
const WSL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "wsl.exe");
function find(): { file: string; inside?: true } {
  if (!windows) return { file: "docker" };
  if ((process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).some((dir) => dir && existsSync(path.join(dir, "docker.exe")))) return { file: "docker" };
  if (existsSync(USUAL)) return { file: USUAL }; // installed after this program was started
  return existsSync(WSL) ? { file: WSL, inside: true } : { file: "docker" };
}
export const inWsl = () => !!find().inside;

// The command for these arguments. Quotes and signs do not get through to WSL unharmed, so they go there as letters and digits only, and are read there by bash. `names`: what it needs from the environment.
export function docker(args: string[], names: string[] = []): { file: string; args: string[]; env?: NodeJS.ProcessEnv } {
  const { file, inside } = find();
  if (!inside) return { file, args };
  const line = Buffer.from(`exec ${["docker", ...args].map(quote).join(" ")}\n`).toString("base64");
  return { file, args: ["-u", "root", "-e", "bash", "-c", `. <(echo ${line}|base64 -d)`], env: { WSL_UTF8: "1", ...(names.length && { WSLENV: [process.env.WSLENV, ...names].filter(Boolean).join(":") }) } };
}
