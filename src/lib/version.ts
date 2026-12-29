import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { windows } from "./platform";
import { addAct, dataDir, read, shared, update as save } from "./store";
import type { VersionView } from "./types";

const AGAIN = 75; // start.mjs starts the program afresh when it ends with this
const EVERY = 60 * 1000; // ask the repository no more often than this
const root = process.cwd();
const file = path.join(dataDir, "update.json");
const run = promisify(execFile);

// Never asks for a login: without a saved one it just fails. The folder can belong to another account than the one this runs as.
async function git(...args: string[]) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LC_ALL: "C" };
  const { stdout } = await run("git", ["-c", `safe.directory=${root.replaceAll("\\", "/")}`, "-C", root, ...args], { env, timeout: 60 * 1000, windowsHide: true });
  return stdout.trim();
}

function reason(e: unknown) {
  const { code, stderr = "", message } = e as { code?: string | number; stderr?: string; message: string };
  if (code === "ENOENT") return "이 PC에 Git이 없습니다.";
  if (/could not read (username|password)|authentication failed|access denied|40[13]/i.test(stderr)) return "저장소에 로그인할 수 없습니다. 자동 시작으로 켜졌으면 저장된 로그인을 쓰지 못합니다.";
  if (/could not read from remote|could not resolve|failed to connect|unable to access|timed out/i.test(stderr)) return "저장소에 연결할 수 없습니다.";
  if (/not a git repository/i.test(stderr)) return "저장소에서 받은 폴더가 아니어서 버전업할 수 없습니다.";
  if (/would be overwritten|not possible to fast-forward|diverging/i.test(stderr)) return "이 PC에서 고친 내용과 겹쳐서 받지 못했습니다.";
  return (stderr || message).trim().split("\n")[0];
}

type Seen = Pick<VersionView, "number" | "date" | "behind" | "commits" | "error">;

// Once for each version that is installed, however many newer ones follow.
async function announce(installed: string) {
  if ((await read()).told === installed) return;
  await save((d) => {
    d.told = installed;
    addAct(d, null, "최신 버전이 나왔어요. 버전업을 눌러서 버전업해 주세요.");
  });
}

async function look(): Promise<Seen> {
  const seen: Seen = { number: null, date: null, behind: 0, commits: [] };
  try {
    // The public repository has one commit for each version it got, named after it; a fork can have its own on top. Elsewhere the commits are counted.
    const named = /^Version (\d+)$/.exec(await git("log", "-1", "-E", "--grep=^Version [0-9]+$", "--format=%s"));
    seen.number = Number(named?.[1] ?? await git("rev-list", "--count", "HEAD"));
    seen.date = await git("log", "-1", "--format=%cI");
    await git("fetch", "--quiet");
    seen.behind = Number(await git("rev-list", "--count", "HEAD..@{u}"));
    if (seen.behind) seen.commits = (await git("log", "--format=%s", "-5", "HEAD..@{u}")).split("\n");
    if (seen.behind) await announce(await git("rev-parse", "HEAD")).catch((e) => console.error("new version not announced", e));
  } catch (e) {
    seen.error = reason(e);
  }
  return seen;
}

export async function version(now = false): Promise<VersionView> {
  if (now || !shared.version || Date.now() - shared.version.at > EVERY) shared.version = { at: Date.now(), value: look() };
  const last = await fs.readFile(file, "utf8").then((t) => JSON.parse(t) as { ok?: boolean; message?: string }, () => null);
  return { ...(await shared.version.value), started: shared.started, failed: last?.ok === false ? last.message ?? "" : null };
}

// Takes the new code, then ends the program; run.mjs builds it and starts again.
export async function update() {
  if (process.env.BACKUP_RESTART !== "yes") throw new Error(`${windows ? "start.bat" : "start.sh"}로 켠 프로그램에서만 버전업할 수 있습니다.`);
  if (shared.updating) throw new Error("이미 버전업하는 중입니다.");
  shared.updating = true; // no backup begins from here on
  try {
    // A service that a backup switched off would stay off.
    if (shared.active.size || Object.values((await read()).state).some((s) => s.stoppedService)) throw new Error("백업 중에는 버전업할 수 없습니다. 끝난 뒤에 누르세요.");
    const { behind, error } = await version(true);
    if (error) throw new Error(error);
    if (!behind) throw new Error("이미 최신 버전입니다.");
    const from = await git("rev-parse", "HEAD");
    const before = await fs.readFile(file, "utf8").catch(() => null);
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(file, JSON.stringify({ from }));
    try {
      await git("merge", "--ff-only", "--quiet", "@{u}");
    } catch (e) {
      await (before === null ? fs.rm(file, { force: true }) : fs.writeFile(file, before));
      throw new Error(reason(e));
    }
    setTimeout(() => process.exit(AGAIN), 500); // after the answer has reached the page
  } catch (e) {
    shared.updating = false;
    throw e;
  }
}
