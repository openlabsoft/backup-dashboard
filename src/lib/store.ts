import type { Login } from "./login";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Run } from "./cancel";
import { stepText } from "./steps";
import type { Act, Job, LogEntry, NotifySettings, Probe, RunState, TrashView, Trial, VersionView } from "./types";

export const dataDir = process.env.BACKUP_DATA_DIR || path.join(process.cwd(), "data");
const file = path.join(dataDir, "backups.json");

type Trashed = { job: Job; state?: RunState; log?: LogEntry[]; at: string };
type Data = { jobs: Job[]; state: Record<string, RunState>; logs?: Record<string, LogEntry[]>; acts?: Act[]; trash?: Trashed[]; trials?: Record<string, Trial>; notify?: NotifySettings; login?: Login };

const ACTS_KEEP = 50;
const LOG_KEEP = 3; // sent with every look at the list; the history file has them all
const historyFile = (id: string) => path.join(dataDir, "history", `${id}.jsonl`);

// The name is kept with it: the backup can be renamed or removed later.
export function addAct(data: Data, job: Pick<Job, "id" | "name"> | null, text: string, tone: Act["tone"] = "did") {
  const act: Act = { id: randomUUID(), job: job?.id ?? "", name: job?.name || "프로그램", text, tone, at: new Date().toISOString() };
  data.acts = [act, ...(data.acts ?? [])].slice(0, ACTS_KEEP);
}

export function addLog(data: Data, id: string, entry: LogEntry) {
  data.logs ??= {};
  data.logs[id] = [entry, ...(data.logs[id] ?? [])].slice(0, LOG_KEEP);
  addAct(data, data.jobs.find((j) => j.id === id) ?? null, entry.ok || entry.cancelled ? entry.message : `백업 실패 · ${entry.step ? `${stepText(entry)}에서 멈춤 · ` : ""}${entry.message}`, entry.ok ? "ok" : entry.cancelled ? "off" : "failed");
  try {
    mkdirSync(path.dirname(historyFile(id)), { recursive: true });
    appendFileSync(historyFile(id), `${JSON.stringify(entry)}\n`);
  } catch (e) {
    console.error("log not written", e); // the backup itself is fine
  }
}

// Newest first. A line cut short by a power loss is left out.
export async function readHistory(id: string): Promise<LogEntry[]> {
  const text = await fs.readFile(historyFile(id), "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return "";
    throw new Error(`로그를 읽을 수 없습니다. (${e.code})`);
  });
  return text.split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line) as LogEntry];
    } catch {
      return [];
    }
  }).reverse();
}

export const removeHistory = (id: string) => fs.rm(historyFile(id), { force: true });

const TRASH_KEEP = 30 * 24 * 60 * 60 * 1000;
export const trashView = (trash: Trashed[] = []): TrashView[] => trash.map(({ job, at }) => ({ id: job.id, name: job.name, type: job.type, until: new Date(Date.parse(at) + TRASH_KEEP).toISOString() }));

// What has been in the trash for a month goes, with its log. The files that were backed up are never touched.
export async function emptyTrash() {
  const old = (t: Trashed) => Date.parse(t.at) + TRASH_KEEP <= Date.now();
  if (!(await read()).trash?.some(old)) return;
  const gone = await update((d) => {
    const ids = (d.trash ?? []).filter(old).map((t) => { addAct(d, t.job, "한 달이 지나 휴지통에서 지웠습니다."); return t.job.id; });
    d.trash = d.trash?.filter((t) => !ids.includes(t.job.id));
    return ids;
  });
  for (const id of gone) await removeHistory(id).catch((e) => console.error("log not removed", e));
}
type GoogleLogin = { jobId: string; clientId: string; verifier: string; redirect: string; at: number };
type Kakao = { looked: number; login?: { state: string; restKey: string; at: number }; access?: { token: string; until: number } };
type Shared = { reach?: (open: boolean) => Promise<void>; kakao: Kakao; started: number; changed?: () => void; updating?: boolean; version?: { at: number; value: Promise<Pick<VersionView, "number" | "date" | "behind" | "commits" | "error">> }; logins: Map<string, GoogleLogin>; access: Map<string, { token: string; until: number }>; lock: Promise<unknown>; queue: Promise<unknown>; active: Set<string>; runs: Map<string, Run>; probes: Map<string, { place: string; at: number; busy: boolean; value: Probe | null }>; timer?: NodeJS.Timeout };

// What is only known while the program runs.
export const shared: Shared = { kakao: { looked: 0 }, started: Date.now(), lock: Promise.resolve(), queue: Promise.resolve(), active: new Set(), runs: new Map(), logins: new Map(), access: new Map(), probes: new Map() };

export async function read(): Promise<Data> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { jobs: [], state: {} };
    throw e;
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, "")) as Data;
  } catch {
    throw new Error(`설정 파일을 읽을 수 없습니다: ${file}`);
  }
}

// Windows refuses to replace a file while anything has it open, even for the moment of a read: try again for a while.
async function replace(from: string, to: string) {
  for (let left = 100; ; left--) {
    try {
      return await fs.rename(from, to);
    } catch (e) {
      if (!left || !["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await new Promise((done) => setTimeout(done, 50));
    }
  }
}

// One change at a time. The previous version is kept as backups.json.bak.
export function update<T>(change: (data: Data) => T): Promise<T> {
  const next = shared.lock.then(async () => {
    const data = await read();
    const result = change(data);
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(data, null, 2));
    await fs.copyFile(file, `${file}.bak`).catch(() => {});
    await replace(`${file}.tmp`, file);
    shared.changed?.();
    return result;
  });
  shared.lock = next.catch(() => {});
  return next;
}
