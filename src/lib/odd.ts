import fs from "node:fs/promises";
import path from "node:path";
import { chained } from "./chain";
import { remark, type Run, thisRun } from "./cancel";
import { partsOf } from "./extra";
import { placesOf } from "./places";
import { isPre } from "./pre";
import { fileOf, isZip } from "./steps";
import { addAct, type Data, read, readHistory, update } from "./store";
import type { Hold, Job, LogEntry, Usual } from "./types";
import { walk } from "./zip";

// A backup that is much smaller than the ones before can mean that files were lost. It is kept like any other, but then no older one is deleted until somebody says that it is all right.
const LAST = 5; // so many of the newest backups tell what is usual
const LESS = 0.5; // smaller than this share of that is odd
const LITTLE = 1024 ** 2; // bytes: a smaller difference means nothing
const NOTHING = 0.05; // unless next to nothing is left

// The one in the middle, or the smaller one of two: a single big one does not make the others look small.
export const middle = (sizes: number[]): number | undefined => sizes.toSorted((a, b) => a - b)[(sizes.length - 1) >> 1];
export const isOdd = (size: number, usual: number) => size < usual * LESS && (usual - size >= LITTLE || size < usual * NOTHING);

// What the size depends on. With other settings what is usual is learned anew.
export function keyOf(job: Job) {
  const { type, method, source, skip, also, extras, host, container, via, remotePath, address, instance } = job, { drive } = placesOf(job)[0];
  return JSON.stringify([type, method, source, skip ?? [], also ?? [], extras ?? [], host, container, via, remotePath, address, instance, drive ? !!drive.files : null, ...(chained(job) ? ["chain"] : [])]);
}

// log: the newest first. Runs that found nothing changed tell no size.
export function usualOf(job: Job, log: LogEntry[], known?: Usual): number | undefined {
  if (known && known.key !== keyOf(job)) return undefined;
  const since = known ? Date.parse(known.since) : 0, all = log.filter((e) => e.ok && e.size !== undefined && Date.parse(e.at) >= since && !isPre(fileOf(e.message)));
  const form = (e: LogEntry) => isZip(fileOf(e.message));
  return middle(all.filter((e) => form(e) === form(all[0])).slice(0, LAST).map((e) => e.whole ?? e.size!)) ?? known?.size;
}

// How big what is going to be backed up is, without what is left out.
export async function sizeOfOriginal(job: Job) {
  const made = job.type === "perforce" && job.method !== "copy" && job.method !== "sync"; // the checkpoint stands for its database
  let size = 0, files: string[] = [];
  const flush = async () => {
    for (const s of await Promise.all(files.map((f) => fs.stat(f).catch(() => null)))) size += s?.size ?? 0;
    files = [];
  };
  for (const { from } of partsOf(job)) {
    for await (const { name, folder } of walk(from, job.skip ?? [])) {
      if (!folder && !(made && /^(db\.|journal|log$)/i.test(name)) && files.push(path.join(from, name)) === 32) await flush();
    }
  }
  await flush();
  return size;
}

// sure: the size is that of the backup itself, or the same as that. Otherwise it only says what this run had better not touch.
async function looksOdd(job: Job, size: number, sure: boolean) {
  const run = thisRun();
  if (!run?.job || run.trial || run.job.id !== job.id) return false;
  if (run.held) return true;
  if (run.usual === undefined) {
    const known = (await read()).usual?.[job.id];
    if (known?.hold) return (run.held = true);
    run.usual = usualOf(run.job, await readHistory(job.id), known) ?? null;
  }
  if (run.usual === null || !isOdd(size, run.usual)) return false;
  if (sure) {
    run.held = true;
    run.hold = { at: new Date(run.progress.began).toISOString(), size, usual: run.usual };
  }
  return true;
}

// Before anything older is deleted for a new backup of this size: the settings with which nothing is, when it is odd.
type Size = number | (() => Promise<number>);
export async function spared(job: Job, size: Size): Promise<Job> {
  const sync = job.method === "sync";
  if (job.pre || (sync && job.gone === "keep")) return job;
  const whole = thisRun()?.pack?.link.whole; // what changed says nothing about what is left of the original
  if (whole !== undefined) size = whole;
  const all: Job = sync ? { ...job, gone: "keep" } : { ...job, keep: Infinity };
  try {
    return await looksOdd(job, typeof size === "number" ? size : await size(), true) ? all : job;
  } catch (e) {
    if ((e as Error).name === "AbortError" || thisRun()?.abort.signal.aborted) throw e;
    console.error("not known whether the backup is odd", job.id, e);
    remark(`오래된 백업은 지우지 못함. ${(e as Error).message}`);
    return all;
  }
}
// Whether the oldest backup may be brought up to date instead of making a new one beside it. That is asked before there is a new one.
export async function mayReuse(job: Job, size: () => Promise<number>) {
  try {
    return !(await looksOdd(job, await size(), false));
  } catch (e) {
    if (thisRun()?.abort.signal.aborted) throw e;
    console.error("size not known before the backup", job.id, e);
    return !thisRun()?.held;
  }
}

// After a run: what was learned. Gives back the hold when it is a new one. entry: of one that went well.
export async function learnUsual(id: string, run: Run, entry?: LogEntry): Promise<Hold | undefined> {
  const { job, hold } = run;
  if (!job || (!entry && !(hold && run.stored))) return undefined;
  return update((d) => {
    const now = d.jobs.find((j) => j.id === id);
    if (!now) return undefined;
    const all = d.usual ??= {}, known = all[id], key = keyOf(job);
    const next: Usual = known?.key === key ? { ...known } : { ...known, key, since: new Date(known ? run.progress.began : 0).toISOString(), size: undefined };
    // The next backup takes away what was left standing.
    if (entry?.size !== undefined && !run.held) delete next.over;
    const fresh = hold && !known?.hold && run.stored;
    if (fresh) {
      next.hold = hold;
      addAct(d, now, "평소보다 용량이 크게 줄어 자동 삭제 멈춤", "failed", "");
    }
    all[id] = next;
    const there = new Set([...d.jobs, ...(d.trash ?? []).map((t) => t.job)].map((j) => j.id));
    for (const one of Object.keys(all)) if (!there.has(one)) delete all[one];
    return fresh ? hold : undefined;
  });
}

// Somebody looked at it and says that it is all right. at: of the one that was looked at.
export const confirmUsual = (id: string, at: unknown) => update((d) => {
  const job = d.jobs.find((j) => j.id === id), hold = d.usual?.[id]?.hold;
  if (!job) throw new Error("없는 백업");
  if (!hold || hold.at !== at) throw new Error("이미 확인됨");
  d.usual![id] = { key: keyOf(job), since: new Date().toISOString(), size: hold.size, over: true };
  addAct(d, job, "용량이 줄어든 백업을 정상으로 확인. 자동 삭제 다시 시작");
});

// More backups can be there than the settings keep: while nothing is deleted, and until the next one after that. Locked files are not counted either.
export const isOver = (d: Pick<Data, "usual" | "marks">, id: string) => !!(d.usual?.[id]?.hold || d.usual?.[id]?.over || d.marks?.some((one) => one.job === id && (one.lock || isPre(one.name))));
export const counting = <T extends Job>(d: Pick<Data, "usual" | "marks">, job: T): T => (isOver(d, job.id) ? { ...job, keep: Infinity } : job);
