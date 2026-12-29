import { FIXED } from "./fixed";
import { MOST } from "./limits";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { check, count } from "./cancel";
import { exec, type Result } from "./exec";
import { exe, isRoot, system, windows } from "./platform";

// The working copies of Git and SVN in a folder: fetched up to date before the folder is backed up. Work that was not sent yet is never touched, and what cannot be fetched is backed up as it is.
export type Copy = { dir: string; kind: "git" | "svn" }; // dir: inside the folder; "" is the folder itself
const longest = () => MOST.hours * 60 * 60 * 1000; // as long as the whole backup may take
const DEEP = FIXED.repoDeep;
const plain = (s: string) => s.replaceAll("/", "\\").toLowerCase();

export async function findCopies(root: string, skip: string[] = [], ms = 15000): Promise<Copy[]> {
  const left = new Set(skip.map(plain));
  const found: Copy[] = [];
  const end = Date.now() + ms;
  let level = [""];
  for (let deep = 0; deep <= DEEP && level.length && Date.now() < end; deep++) {
    const next: string[] = [];
    for (let i = 0; i < level.length && Date.now() < end; i += 32) {
      check();
      await Promise.all(level.slice(i, i + 32).map(async (dir) => {
        const all = await fs.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
        const kind = all.some((e) => e.name === ".git") ? "git" : all.some((e) => e.name === ".svn" && e.isDirectory()) ? "svn" : undefined;
        if (kind) return void found.push({ dir, kind });
        for (const e of all) {
          const below = path.join(dir, e.name);
          if (e.isDirectory() && !left.has(plain(e.name)) && !left.has(plain(below))) next.push(below);
        }
      }));
    }
    level = next;
  }
  return found.sort((a, b) => a.dir.localeCompare(b.dir));
}

type Run = { uid?: number; gid?: number; env: NodeJS.ProcessEnv };

// Started with sudo, it works as the owner of the files: with their keys, and so that the new files are theirs.
async function owner(dir: string): Promise<Run> {
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_SSH_COMMAND: "ssh -oBatchMode=yes" };
  if (windows || !isRoot()) return { env };
  const { uid, gid } = await fs.stat(dir);
  if (!uid) return { env };
  const home = system === "mac" ? undefined : (await fs.readFile("/etc/passwd", "utf8").catch(() => "")).split("\n").map((l) => l.split(":")).find((l) => Number(l[2]) === uid)?.[5];
  return { uid, gid, env: { ...env, HOME: home ?? (system === "mac" ? path.dirname(dir) : "/") } };
}

// Not stopped by a cancel: cut off in the middle it would leave the working copy locked.
const whole = (file: string, args: string[], run: Run) => new Promise<Result>((done) => execFile(file, args, { ...run, windowsHide: true, timeout: longest(), maxBuffer: 32 * 1024 * 1024 }, (e, out, err) => done({ code: e ? (typeof e.code === "number" ? e.code : -1) : 0, output: `${out}${err}`.trim() || String(e?.message ?? "") })));

const why = (output: string) => {
  if (/ENOENT|not recognized/i.test(output)) return "프로그램 미설치";
  if (/authentication|could not read (username|password)|permission denied|authorization|access denied|terminal prompts|E170001|E215004|403|401/i.test(output)) return "로그인 필요";
  if (/could not resolve|unable to (connect|access)|timed out|could not read from remote|E170013|E731001|E670|refused/i.test(output)) return "서버에 연결할 수 없음";
  if (/would be overwritten|not possible to fast-forward|diverging|divergent/i.test(output)) return "올리지 않은 작업 있음";
  return output.split("\n").filter(Boolean).at(-1)?.slice(0, 160) ?? "알 수 없는 이유";
};

function git(dir: string, run: Run) {
  // What the copy itself could start stays off: hooks and the like.
  const set = [`safe.directory=${dir.replaceAll("\\", "/")}`, `core.hooksPath=${windows ? "NUL" : "/dev/null"}`, "core.fsmonitor=false", "merge.autoStash=false", "submodule.recurse=false", "gc.auto=0", "maintenance.auto=false"].flatMap((s) => ["-c", s]);
  return { ask: (...args: string[]) => exec("git", [...set, "-C", dir, ...args], { ...run, timeout: longest() }), whole: (...args: string[]) => whole("git", [...set, "-C", dir, ...args], run) };
}

async function pull(dir: string, only: boolean): Promise<string | null> {
  const { ask, whole: finish } = git(dir, await owner(dir));
  const at = await ask("rev-parse", "HEAD");
  if (at.code !== 0) return why(at.output);
  const from = await ask("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}");
  if (from.code !== 0) return "받아 올 곳이 정해져 있지 않음";
  const got = await ask("fetch", "--quiet", "--no-write-fetch-head", ...(only ? ["--dry-run"] : [])); // without the file that would make every backup look changed
  if (got.code !== 0) return why(got.output);
  if (only) return null;
  const { code, output } = await finish("merge", "--ff-only", "--quiet", "@{u}");
  return code === 0 ? null : why(output);
}

const svnProgram = () => (windows ? [process.env.ProgramFiles, process.env.ProgramW6432].flatMap((p) => (p ? [path.join(p, "TortoiseSVN", "bin", "svn.exe"), path.join(p, "SlikSvn", "bin", "svn.exe")] : [])).find((p) => existsSync(p)) : undefined) ?? exe("svn");

async function svnUpdate(dir: string, only: boolean): Promise<string | null> {
  const run = await owner(dir);
  const file = svnProgram();
  const reach = await exec(file, ["info", "--non-interactive", "-r", "HEAD", dir], { ...run, timeout: longest() });
  if (reach.code !== 0) return why(reach.output);
  const changed = await exec(file, ["status", "-q", "--ignore-externals", dir], { ...run, timeout: longest() });
  if (changed.code !== 0) return why(changed.output);
  if (/^[^X\s]/m.test(changed.output)) return "올리지 않은 작업 있음"; // merging into it could leave conflicts
  if (only) return null;
  const { code, output } = await whole(file, ["update", "--quiet", "--non-interactive", "--accept", "postpone", dir], run);
  if (code === 0) return null;
  await whole(file, ["cleanup", dir], run);
  return why(output);
}

// Says in one or two sentences what came of it; `only`: just looks whether it would work.
export async function fetchLatest(root: string, skip: string[] = [], only = false): Promise<string> {
  const copies = await findCopies(root, skip, 60000);
  if (!copies.length) return "";
  const failed: string[] = [];
  for (const [i, { dir, kind }] of copies.entries()) {
    count(i, copies.length, "repos");
    check();
    const full = path.join(root, dir);
    const reason = await (kind === "git" ? pull : svnUpdate)(full, only);
    check();
    if (reason) failed.push(`${dir || path.basename(root)} (${reason})`);
  }
  const names = failed.slice(0, 5).join(", ") + (failed.length > 5 ? " …" : "");
  const good = copies.length - failed.length;
  return [
    good && (only ? `최신으로 받을 수 있는 곳 ${good}개` : `최신으로 받은 곳 ${good}개`),
    failed.length && (only ? `최신으로 받지 못해 그대로 백업할 곳 ${failed.length}개: ${names}` : `최신으로 받지 못해 그대로 백업한 곳 ${failed.length}개: ${names}`),
  ].filter(Boolean).join(". ");
}
