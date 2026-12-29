import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Transform } from "node:stream";
import { exec, stream } from "./exec";
import { type Held, HELD, viaOf } from "./held";
import { exe, windows } from "./platform";
import { quote, reach, wrong } from "./remote";
import type { Job } from "./types";

// A command where a database, a container or Jenkins is: on this PC, inside a container, or on another computer.
// A password never is part of the command, where others on that computer could read it: it goes in the environment, or as input.
export type Call = { secret?: [name: string, value: string]; env?: Record<string, string>; input?: string; user?: string; raw?: boolean }; // raw: for Docker itself instead of inside the container; user: whose account it runs with
type Line = { file: string; args: string[]; env?: NodeJS.ProcessEnv; input?: string };

export function lineOf(job: Job, cmd: string[], { secret, env = {}, input, user, raw }: Call = {}): Line {
  const via = viaOf(job);
  if (via === "local" && !raw) {
    const own = { ...process.env, ...env, ...(secret && { [secret[0]]: secret[1] }) };
    return user && !windows ? { file: "runuser", args: ["-u", user, "--", ...cmd], env: own, input } : { file: cmd[0], args: cmd.slice(1), env: own, input };
  }
  const names = [...Object.entries(env).map(([k, v]) => `${k}=${v}`), ...(secret ? [secret[0]] : [])]; // without a value Docker takes the one it has itself
  const inside = raw ? ["docker", ...cmd]
    : job.container ? ["docker", "exec", ...(input !== undefined ? ["-i"] : []), ...(user ? ["-u", user] : []), ...names.flatMap((n) => ["-e", n]), job.container, ...cmd]
    : [...(Object.keys(env).length ? ["env", ...names.filter((n) => n.includes("="))] : []), ...cmd];
  if (via !== "ssh") return { file: inside[0], args: inside.slice(1), env: { ...process.env, ...(secret && { [secret[0]]: secret[1] }) }, input };
  const there = ["sudo", "-n", ...(user && !job.container && !raw ? ["-u", user] : []),
    ...(secret ? ["sh", "-c", `IFS= read -r ${secret[0]}; export ${secret[0]}; exec "$@"`, "sh"] : []), ...inside];
  return { file: "ssh", args: [...reach(job), there.map(quote).join(" ")], input: secret ? `${secret[1]}\n${input ?? ""}` : input };
}

export async function said(job: Job, cmd: string[], call?: Call) {
  const { file, args, env, input } = lineOf(job, cmd, call);
  return exec(file, args, { env, input });
}
export async function ask(job: Job, cmd: string[], what: string, call?: Call) {
  const { code, output } = await said(job, cmd, call);
  if (code !== 0) throw wrong(what, output);
  return output;
}
// What it prints goes to a file here, through all of `change`.
export async function fetchTo(job: Job, cmd: string[], target: string, what: string, change: Transform[], call?: Call) {
  const { file, args, env, input } = lineOf(job, cmd, call);
  const { code, output } = await stream(file, args, target, change, undefined, { env, input });
  if (code !== 0) throw wrong(what, output);
  return output;
}
export const shell = (script: string, ...words: string[]) => ["sh", "-c", script, "sh", ...words];

// Where the programs of a database usually are on Windows and the Mac. The newest one is taken.
const PF = process.env.ProgramFiles ?? "C:\\Program Files", PF86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
const USUAL: Partial<Record<Held, string[]>> = windows ? {
  postgres: [`${PF}\\PostgreSQL\\*\\bin`],
  mysql: [`${PF}\\MySQL\\MySQL Server *\\bin`],
  mariadb: [`${PF}\\MariaDB *\\bin`],
  mongodb: [`${PF}\\MongoDB\\Tools\\*\\bin`],
  mssql: [`${PF}\\Microsoft SQL Server\\Client SDK\\ODBC\\*\\Tools\\Binn`, `${PF}\\Microsoft SQL Server\\*\\Tools\\Binn`],
  redis: [`${PF}\\Redis`, `${PF}\\Memurai`, `${PF86}\\Redis`],
} : { postgres: ["/opt/homebrew/opt/postgresql*/bin", "/usr/local/opt/postgresql*/bin", "/usr/lib/postgresql/*/bin"], mysql: ["/usr/local/mysql/bin", "/opt/homebrew/opt/mysql*/bin"], mariadb: ["/opt/homebrew/opt/mariadb*/bin"], mongodb: ["/opt/homebrew/bin"], mssql: ["/opt/mssql-tools18/bin", "/opt/mssql-tools/bin"], cassandra: ["/opt/cassandra/bin", "/opt/homebrew/bin"] };

async function here(job: Job, names: string[]) {
  const files = names.map((n) => (path.isAbsolute(n) ? n : exe(n)));
  if (job.tools) return files.map((f) => path.join(job.tools!, path.basename(f))).find((f) => existsSync(f));
  for (const f of files) {
    if (path.isAbsolute(f) && existsSync(f)) return f;
    const { code, output } = await exec(windows ? "where.exe" : "which", [f]);
    if (code === 0) return output.split(/\r?\n/)[0].trim();
  }
  for (const pattern of USUAL[job.type as Held] ?? []) {
    const found: string[] = [];
    for await (const dir of fs.glob(pattern.replaceAll("\\", "/"))) found.push(path.normalize(dir));
    found.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const dir of found) for (const f of files) if (existsSync(path.join(dir, path.basename(f)))) return path.join(dir, path.basename(f));
  }
}

// The first of these programs that is there.
export async function program(job: Job, names: string[]): Promise<string> {
  const what = path.posix.basename(names[0]);
  const none = () => new Error(viaOf(job) === "local" ? `이 PC에서 ${what} 프로그램을 찾을 수 없음. 도구 폴더 위치 필요` : job.container ? `컨테이너 안에 ${what} 프로그램이 없음` : `서버에 ${what} 프로그램이 없음`);
  if (viaOf(job) === "local") {
    const found = await here(job, names);
    if (!found) throw none();
    return found;
  }
  const { code, output } = await said(job, shell('for p in "$@"; do command -v "$p" && exit 0; done; exit 9', ...names));
  if (code === 9) throw none();
  if (code !== 0) throw wrong(`${HELD[job.type as Held]}에 연결할 수 없음.`, output);
  return output.split("\n")[0].trim();
}
