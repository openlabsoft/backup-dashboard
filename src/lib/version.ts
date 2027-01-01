import { fail, finishFiles, log, warn } from "./log";
import { FIXED } from "./fixed";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { actor } from "./actor";
import { limitsNow } from "./limits";
import { ownerFetch } from "./owner-fetch";
import { windows } from "./platform";
import { addAct, dataDir, read, shared, update as save } from "./store";
import type { VersionView } from "./types";

const AGAIN = 75; // start.mjs starts the program afresh when it ends with this
// How often the repository is asked, while a page is open: often in developer mode. The button on the page asks at once.
const every = async () => ((await read()).dev ? FIXED.versionDev : FIXED.version);
const root = process.cwd();
const file = path.join(dataDir, "update.json");
const run = promisify(execFile);

// Never asks for a login: without a saved one it just fails. The folder can belong to another account than the one this runs as.
async function git(...args: string[]) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LC_ALL: "C" };
  const { stdout } = await run("git", ["-c", `safe.directory=${root.replaceAll("\\", "/")}`, "-C", root, ...args], { env, timeout: 60 * 1000, windowsHide: true });
  return stdout.trim();
}

const REFUSED = windows
  ? /could not read (username|password)|authentication failed|(?:remote:|http basic:).*access denied|(?:returned error:|http(?:\/[\d.]+)?)\s*40[13]\b/i
  : /could not read (username|password)|authentication failed|access denied|40[13]/i;
// A service has no personal Git login. Only the scheduler can use an existing
// owner session. A missing session or a failed task keeps the original error.
async function asOwner() {
  const shell = path.join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const result = await run(shell, ["-NoProfile", "-NonInteractive", "-Command", ownerFetch], { cwd: root, windowsHide: true, timeout: 90000 });
  return result.stdout.trim();
}

// What is new in the repository. It can refuse a login that it takes a moment later, so that is tried again.
async function fetched() {
  await read(); // the settings, for how often
  const tries = limitsNow().again;
  for (let left = tries; ; left--) {
    try {
      return await git("fetch", "--quiet");
    } catch (e) {
      if (!REFUSED.test((e as { stderr?: string }).stderr ?? "")) throw e;
      if (windows && left === tries) {
        const result = await asOwner().catch(() => "");
        if (result === "fetched") return;
        if (result !== "other") throw e;
      }
      if (left < 1) throw e;
      warn(`the repository refused the login, ${left} more tries`);
      await new Promise((done) => setTimeout(done, FIXED.versionAgain));
    }
  }
}

function reason(e: unknown) {
  const { code, stderr = "", message } = e as { code?: string | number; stderr?: string; message: string };
  if (code === "ENOENT") return "이 PC에 Git이 없음";
  if (REFUSED.test(stderr)) return "저장소에 로그인할 수 없음. 자동 시작된 상태에서는 저장된 로그인 사용 불가";
  if (/could not read from remote|could not resolve|failed to connect|unable to access|timed out/i.test(stderr)) return "저장소에 연결할 수 없음";
  if (/not a git repository/i.test(stderr)) return "저장소에서 받은 폴더가 아니어서 버전업할 수 없음";
  if (/would be overwritten|not possible to fast-forward|diverging/i.test(stderr)) return "이 PC에서 고친 내용과 겹쳐서 받지 못함";
  if (windows && /:\/\/|@[^ ]+:|password|token|authorization/i.test(stderr || message)) return "저장소에 연결할 수 없음";
  return (stderr || message).trim().split("\n")[0];
}

type Seen = Pick<VersionView, "number" | "date" | "behind" | "commits" | "error">;

// Once for each version that is installed, however many newer ones follow.
async function announce(head: string) {
  if ((await read()).told === head) return;
  await save((d) => {
    d.told = head;
    addAct(d, null, "최신 버전 있음", "did", "");
  });
}

// The version that runs is the one the folder had when this program started. The folder can be newer already, when somebody else took the new code:
// then only a start is missing, and that is offered in the same way.
type Own = { head: string; number: number; date: string };
async function find(): Promise<Own> {
  const head = await git("rev-parse", "HEAD");
  return { head, number: await numberOf(head), date: await git("log", "-1", "--format=%cI", head) };
}
async function numberOf(head: string) {
  // The public repository has one commit for each version it got, named after it ("Version 214: what was done"); a fork can have its own on top. Elsewhere the commits are counted.
  const named = /^Version (\d+)\b/.exec(await git("log", "-1", "-E", "--grep=^Version [0-9]+(:|$)", "--format=%s", head));
  return Number(named?.[1] ?? await git("rev-list", "--count", head));
}
export const running = find().catch(() => null); // looked up at once, before anybody can change the folder

// How the last update went, kept with the other records: told once, by the program that starts after it. ok is written by run.mjs.
type Update = { from: string; ok?: boolean; message?: string; at?: string; by?: string; was?: number; to?: number; told?: true };
const kept = (d: Parameters<Parameters<typeof save>[0]>[0], { was, to, by, at }: Update, wrong: string) => addAct(d, null, wrong ? `버전업 실패 ${wrong}` : `버전업 성공 ${was} → ${to}`, wrong ? "failed" : "ok", by, {
  kind: "version", ms: Date.now() - Date.parse(at!), facts: [["원래 버전", String(was ?? "")], ["새 버전", String(to ?? "")]],
});
void running.then(async () => {
  const last = await fs.readFile(file, "utf8").then((t) => JSON.parse(t) as Update, () => null);
  if (!last?.at || last.told || last.ok === undefined) return;
  await save((d) => kept(d, last, last.ok ? "" : last.message ?? "새 버전을 만들지 못함"));
  await fs.writeFile(file, JSON.stringify({ ...last, told: true }));
}).catch((e) => console.error("update not kept", e));

let retryAfter = 0, delay = 0;
let said = ""; // the last problem: it is logged once, not every few seconds
async function look(pace: number): Promise<Seen> {
  const seen: Seen = { number: null, date: null, behind: 0, commits: [] };
  try {
    const { head, number, date } = await running ?? await find();
    Object.assign(seen, { number, date });
    const offline = await fetched().then(() => null, (e) => e as unknown);
    if (windows) {
      const refused = offline && REFUSED.test((offline as { stderr?: string }).stderr ?? "");
      delay = refused ? Math.min(FIXED.versionDevFor, 2 * Math.max(pace, delay)) : 0;
      retryAfter = delay ? Date.now() + delay : 0;
    }
    const newer = ["HEAD", ...(offline ? [] : ["@{u}"]), `^${head}`];
    seen.behind = Number(await git("rev-list", "--count", ...newer));
    if (seen.behind) seen.commits = (await git("log", "--format=%s", "-5", ...newer)).split("\n");
    else if (offline) throw offline;
    if (seen.behind) await announce(head).catch((e) => console.error("new version not announced", e));
  } catch (e) {
    seen.error = reason(e);
    if (said !== seen.error) warn("looking for a new version failed:", windows ? seen.error : (e as { stderr?: string }).stderr?.trim() || (e as Error).message);
  }
  if (said && !seen.error) log("looking for a new version works again");
  said = seen.error ?? "";
  return seen;
}

let looking = false;
export async function version(now = false): Promise<VersionView> {
  const pace = await every();
  // One look at a time: with a slow repository it can take longer than the time between two.
  if (!shared.version || (!looking && (now || (Date.now() >= retryAfter && Date.now() - shared.version.at > pace * 0.8)))) {
    looking = true;
    shared.version = { at: Date.now(), value: look(pace).finally(() => { looking = false; }) };
  }
  const last = await fs.readFile(file, "utf8").then((t) => JSON.parse(t) as { ok?: boolean; message?: string }, () => null);
  return { every: pace, ...(await shared.version.value), started: shared.started, failed: last?.ok === false ? last.message ?? "" : null };
}

export function updateBlock() {
  if (process.env.BACKUP_RESTART !== "yes") return `${windows ? "start.bat" : "start.sh"}로 켠 프로그램에서만 버전업 가능`;
  if (shared.updating) return shared.versioning ? "이미 버전업 중" : "대시보드 중지 중";
}

export function canUpdate() {
  const reason = updateBlock();
  if (reason) throw new Error(reason);
}

// Takes the new code, then ends the program; run.mjs builds it and starts again. `busy`: something runs that must not be cut off. `last`: what is written down before the end. `booked`: nobody is there to be told why it failed.
export async function update(busy: () => Promise<boolean>, last: () => Promise<unknown>, booked = false) {
  canUpdate();
  shared.versioning = { by: actor() };
  shared.updating = true; // nothing begins from here on
  const own: Update = { from: "", at: new Date().toISOString(), by: actor(), was: (await running)?.number };
  try {
    if (await busy()) throw new Error("백업 중에는 버전업 불가. 끝난 뒤 가능");
    shared.changed?.();
    const { behind, error } = await version(true);
    if (error) throw new Error(error);
    if (!behind) throw new Error("이미 최신 버전");
    const from = await git("rev-parse", "HEAD");
    Object.assign(own, { from, to: await numberOf("@{u}").catch(() => undefined) });
    await last();
    const before = await fs.readFile(file, "utf8").catch(() => null);
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(file, JSON.stringify(own));
    try {
      if (Number(await git("rev-list", "--count", "HEAD..@{u}"))) await git("merge", "--ff-only", "--quiet", "@{u}"); // otherwise the folder has it already
    } catch (e) {
      await (before === null ? fs.rm(file, { force: true }) : fs.writeFile(file, before));
      throw new Error(reason(e));
    }
    log(`update: ${from.slice(0, 7)} → ${(await git("rev-parse", "HEAD")).slice(0, 7)}, starting again`);
    setTimeout(() => void finishFiles().then(() => process.exit(AGAIN)), 500); // after the answer has reached the page
  } catch (e) {
    shared.versioning = undefined;
    shared.updating = false;
    fail("update failed", e);
    const { message } = e as Error;
    if (own.from || booked) await save((d) => kept(d, own, message)).catch(console.error);
    if (booked) await fs.writeFile(file, JSON.stringify({ ...own, ok: false, message, told: true })).catch(console.error); // the page tells it from here
    shared.changed?.();
    throw e;
  }
}
