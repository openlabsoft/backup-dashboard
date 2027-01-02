import fs from "node:fs/promises";
import path from "node:path";
import { as } from "./actor";
import { choose, doneUntil, periodOf } from "./archive-plan";
import { check, isCancel } from "./cancel";
import { alreadyThere, begin, bring, copyView, notCopying, storeDir, storesOf } from "./copies";
import { allStores } from "./depot-place";
import { calledOn } from "./depots";
import { Other, seen, untouched } from "./disk-files";
import { locate } from "./download";
import { nameAt } from "./file-kind";
import { forgetMark, lookAt, markCopy } from "./file-marks";
import { checkCopyPath, dropGuest, GUEST, rootOf } from "./guests";
import { log, mask } from "./log";
import { only, placesOf, STORE_PLACE, storeSubs } from "./places";
import { diskThere } from "./platform";
import { lookAgain } from "./room";
import { quietUntil } from "./schedule";
import { ship, shippingCard, shipView } from "./ship";
import { refuse, sharing } from "./store-fault";
import { storePath } from "./store-path";
import { fileOf, plainName } from "./steps";
import { addAct, type Data, read, readHistory, shared, update } from "./store";
import { markAt } from "./swap";
import type { Archive, Archived, ArchivedFile, Job, LogEntry } from "./types";

// Keeps one backup of every week, month or year in a store for copies, for each of them by itself. Only what is whole there is written down, and only what was brought by this is ever deleted for the count.
const AGAIN = 30 * 60 * 1000, LATEST = 6 * 60 * 60 * 1000; // after one that failed
type Brought = Omit<ArchivedFile, "at">;
type Line = { job: Job; key: string; rule: Archive; to: string; title: string; state?: Archived; cloud?: string };

function linesOf(d: Data, job: Job): Line[] {
  if (!job.archive || job.draft || job.returned || job.method === "sync") return [];
  const state = d.archived?.[job.id] ?? {};
  return [
    ...storesOf(job.stores).map((s) => ({ key: s.id, to: s.dest, title: s.title, cloud: undefined as string | undefined })),
    ...(d.cardClouds ?? []).filter((s) => s.owner === job.id).map((s) => ({ key: s.key, to: s.link ?? s.id, title: calledOn(d, s), cloud: s.link ?? s.id })),
  ].flatMap((one) => { const rule = job.archive![one.key]; return rule && one.to ? [{ ...one, job, rule, state: state[one.key] }] : []; });
}

// What was looked at already and had nothing to keep, until there is another backup.
const nothing = new Map<string, string>();
const keyOf = ({ job, key }: Line) => `${job.id} ${key}`;
const stampOf = (d: Data, { job, rule, to }: Line) => JSON.stringify([d.state[job.id]?.lastSuccess, d.usual?.[job.id]?.hold?.at, rule, to]);
function dueAt(d: Data, line: Line): number | null {
  const { job, rule, to, state } = line, last = d.state[job.id]?.lastSuccess;
  if (!last || nothing.get(keyOf(line)) === stampOf(d, line) || periodOf(rule.every, Date.parse(last)) <= doneUntil(rule, to, state)) return null;
  return state?.fail ? Date.parse(state.fail.at) + Math.min(AGAIN * 2 ** (state.fail.tries - 1), LATEST) : 0;
}
// When the next one has its turn. Null: nothing waits.
export function archiveAt(d: Data): number | null {
  const all = d.jobs.flatMap((job) => linesOf(d, job)).flatMap((line) => dueAt(d, line) ?? []);
  return all.length ? Math.max(quietUntil(), Math.min(...all)) : null;
}

// What the other stores of the card brought into the very same folder: two entries in the list of stores can be one folder. A file there is deleted only when none of them keeps it any more.
function besides(d: Data, { job: { id }, key, cloud }: Pick<Line, "job" | "key" | "cloud">): ArchivedFile[] {
  const job = d.jobs.find((j) => j.id === id), all = allStores(d), root = (to?: string) => { const its = all.find((s) => s.id === to); return its && rootOf(its); };
  const keys = cloud ? (d.cardClouds ?? []).filter((s) => s.owner === id && s.key !== key && root(s.link ?? s.id) === root(cloud)).map((s) => s.key) : job ? sharing(job, key).map((s) => s.id) : [];
  return keys.flatMap((one) => d.archived?.[id]?.[one]?.files ?? []);
}
const isOne = (a: ArchivedFile, b: ArchivedFile) => a.name === b.name && a.made === b.made && a.mark === b.mark && a.guest === b.guest;

const going = new Set<string>();
// One for each card at a time; what is left goes on when that one is over.
export async function archiveDue(): Promise<void> {
  if (shared.updating || shared.reserved || Date.now() < quietUntil()) return;
  const d = await read(), now = Date.now();
  for (const job of d.jobs) {
    if (going.has(job.id) || shared.active.has(job.id) || shippingCard(job.id)) continue;
    const line = linesOf(d, job).find((one) => { const at = dueAt(d, one); return at !== null && at <= now; });
    if (!line) continue;
    going.add(job.id);
    void as("", () => keep(d, line)).catch((e) => console.error("not kept", job.id, e)).finally(() => { going.delete(job.id); }).then((more) => { if (more) return archiveDue(); });
  }
}
// After a backup that went well: at once, not only when that failed the last time long enough ago.
export async function archiveAfter(id: string) {
  if (Object.values((await read()).archived?.[id] ?? {}).some((one) => one.fail)) await update((d) => { for (const one of Object.values(d.archived?.[id] ?? {})) if (one.fail) one.fail.at = new Date(0).toISOString(); });
  await archiveDue();
  // A smaller count that was set since then.
  const d = await read(), job = d.jobs.find((j) => j.id === id);
  if (job && !going.has(id)) for (const line of linesOf(d, job)) await tidy(line);
}

const put = (line: Line, change: (one: Archived) => void) => update((d) => { change(((d.archived ??= {})[line.job.id] ??= {})[line.key] ??= { files: [] }); });
const busy = (why: string) => /^(백업 파일을 복사하거나|백업 중|버전업 중)/.test(why);

// True: something was done, and there can be more.
async function keep(d: Data, line: Line): Promise<boolean> {
  const { job, rule, to, state } = line, hold = d.usual?.[job.id]?.hold, history = await readHistory(job.id);
  const chosen = choose(rule, doneUntil(rule, to, state), history, hold && Date.parse(hold.at));
  if (!chosen) { nothing.set(keyOf(line), stampOf(d, line)); return true; }
  const { entry, period } = chosen, main = fileOf(entry.message)!;
  const names = new Set([main, ...Object.values(entry.names ?? {})]);
  const isThis = (f: ArchivedFile) => (names.has(f.name) || names.has(plainName(f.name))) && f.made === entry.at;
  const done = (brought?: Brought) => update((d) => {
    const one = ((d.archived ??= {})[job.id] ??= {})[line.key] ??= { files: [] };
    // Brought by another store of the card that is the same folder: then it counts here too.
    const file = brought ?? (one.files.some(isThis) ? undefined : besides(d, line).find(isThis));
    one.last = { every: rule.every, period, to, name: main, made: entry.at, at: new Date().toISOString() };
    if (file) one.files.push({ ...file, at: one.last.at });
    delete one.fail;
  });
  try {
    // The same backup can be the first one of a week and of a month.
    if (state?.last?.to === to && state.files.some(isThis)) await done();
    // Sent there once more it would count as sent by hand, for both.
    else if (line.cloud && besides(d, line).some((f) => isThis(f) && d.guests?.some((g) => g.id === f.guest))) await done();
    else await (line.cloud ? toCloud(line, entry, done) : toFolder(line, entry, done));
  } catch (e) {
    const why = mask((e as Error).message);
    if (busy(why)) return false;
    log(`${job.id}: ${main} not kept in ${line.title}: ${why}`);
    await put(line, (one) => { one.fail = { at: new Date().toISOString(), why, tries: (one.fail?.tries ?? 0) + 1 }; });
    return true;
  }
  await tidy(line);
  return true;
}

async function tidy(line: Line) {
  const { job: { id }, rule: { keep } } = line;
  // Nothing at all is deleted while a backup looks odd.
  if (!keep || (await read()).usual?.[id]?.hold) return;
  await prune(line, keep).catch((e: Error) => {
    console.error("kept ones not deleted", id, e);
    if (!busy(e.message)) return put(line, (one) => { one.stuck = mask(e.message); });
  });
}

const lyingIn = (store: string, sub: string) => `${STORE_PLACE}${store} ${sub}`; // as the view calls it
async function toFolder(line: Line, entry: LogEntry, done: (file?: Brought) => Promise<unknown>) {
  const { jobs } = await read(), job = jobs.find((j) => j.id === line.job.id), to = storesOf(job?.stores).find((s) => s.id === line.key);
  if (!job || !to || to.dest !== line.to) throw new Error("그 사이에 영구 저장소가 바뀜");
  refuse(job, to, jobs);
  if (!diskThere(to.dest)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
  const main = fileOf(entry.message)!;
  let good = false;
  begin(job.id, "copy", to.title, [["파일", main], ["복사한 곳", `${to.title} ${storeDir(job, to)}`], ["방법", "자동 보관"]], async (one) => {
    refuse(job, to, (await read()).jobs);
    let reason = "백업 파일이 저장 위치에 없음";
    for (const place of placesOf(job)) {
      const name = nameAt(entry, place.id);
      if (!name) continue;
      check();
      try {
        const from = only(job, place), found = await locate(from, name);
        if (!found) continue;
        if (to.depot?.sub.includes("/")) await storePath(to.dest, to.depot.sub, true);
        const target = path.join(storeDir(job, to), name), there = await alreadyThere(found, target, one);
        if (!there) await bring(from, found, target, one, { made: entry.at, replace: false });
        if (!there) await markCopy({ job: job.id, place: place.id, name }, { job: job.id, place: lyingIn(to.id, path.relative(to.dest, storeDir(job, to)).split(path.sep).join("/")), name });
        // One that was there before was put there by somebody: it counts, and is not for this to delete.
        await done(there ? undefined : { name, made: entry.at, mark: await markAt(target) });
        good = true;
        return there ? "이미 있음" : "백업 파일 복사 완료";
      } catch (e) {
        if (isCancel(e)) throw e;
        reason = (e as Error).message;
      }
    }
    throw new Error(reason);
  }, undefined, main);
  await shared.queue;
  if (!good) throw new Error(copyView(job.id)?.ended?.text ?? "복사 실패");
}

async function toCloud(line: Line, entry: LogEntry, done: (file?: Brought) => Promise<unknown>) {
  const { job, cloud } = line;
  let reason = "백업 파일이 저장 위치에 없음";
  for (const place of placesOf(job)) {
    const name = nameAt(entry, place.id);
    if (!name) continue;
    try {
      await ship({ id: job.id, from: place.id, name, pc: "", to: "", depot: cloud! }, "admin", false);
      for (;;) {
        const ended = shipView(job.id)?.ended;
        if (!ended) { await new Promise((go) => setTimeout(go, 500)); continue; }
        if (!ended.good) throw new Error(ended.text);
        if (ended.text === "이미 있음") return void await done();
        break;
      }
      const d = await read(), depot = allStores(d).find((s) => s.id === cloud);
      const guest = depot && d.guests?.findLast((g) => g.job.id === job.id && (g.name === name || plainName(g.name) === name) && g.root === rootOf(depot));
      return void await done(guest && { name: guest.name, made: entry.at, guest: guest.id });
    } catch (e) {
      reason = (e as Error).message;
      if (reason === "이미 그 저장소에 있음") return void await done();
      if (busy(reason)) throw e;
    }
  }
  throw new Error(reason);
}

// It goes by what was written down when it came. The activity, by which copies made by hand are known, does not reach back for years.
async function dropFile(id: string, key: string, target: string, file: ArchivedFile, place: string) {
  const { jobs } = await read(), job = jobs.find((j) => j.id === id), store = storesOf(job?.stores).find((s) => s.id === key);
  if (!job || !store) throw new Error("없는 영구 저장소");
  notCopying(id);
  if (shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  refuse(job, store, jobs);
  shared.active.add(id);
  try {
    await checkCopyPath(store.dest, target);
    if ((await fs.lstat(target)).isDirectory()) await untouched(target, Date.parse(file.at));
    if (await markAt(target) !== file.mark) throw new Error("백업할 때와 내용이 달라 삭제 불가");
    await fs.rm(target, { recursive: true, force: true, maxRetries: 3 });
    await update((d) => { forgetMark(d, { job: id, place, name: file.name }); addAct(d, job, `백업 파일 삭제 ${file.name} (${store.title})`); });
  } finally {
    shared.active.delete(id);
    seen.clear();
    lookAgain();
    shared.changed?.();
  }
}

// The oldest ones that were brought by this go when there are more than wanted. One that is not as it was brought, or lies elsewhere now, is not counted and never touched. Nor is one that somebody locked; it stays written down, and counts again once it is unlocked.
async function prune(line: Line, most: number) {
  const { job: { id }, key, cloud } = line, d = await read(), job = d.jobs.find((j) => j.id === id), all = d.archived?.[id]?.[key]?.files ?? [];
  if (!job || all.length <= most) return;
  const store = job.stores?.find((s) => s.id === key);
  if (!cloud && (!store || !diskThere(store.dest))) return;
  const mine: { file: ArchivedFile; place: string; drop: () => Promise<unknown> }[] = [], gone: ArchivedFile[] = [], isLocked = (d: Data, place: string, { name }: ArchivedFile) => !!lookAt(d, { job: id, place, name }).lock;
  for (const file of all) {
    if (cloud) {
      const place = GUEST + file.guest;
      if (file.guest && d.guests?.some((g) => g.id === file.guest)) mine.push({ file, place, drop: () => dropGuest(place, { id, name: file.name }) });
      else gone.push(file);
      continue;
    }
    for (const sub of storeSubs(job, store!)) {
      const target = path.join(store!.dest, sub, file.name);
      const mark = await markAt(target);
      if (!mark || mark !== file.mark) continue;
      const place = lyingIn(key, sub);
      mine.push({ file, place, drop: () => dropFile(id, key, target, file, place) });
      break;
    }
    if (mine.at(-1)?.file !== file) gone.push(file);
  }
  const old = mine.filter(({ file, place }) => !isLocked(d, place, file)).toSorted((a, b) => Date.parse(b.file.made) - Date.parse(a.file.made)).slice(most);
  const same = (a: ArchivedFile, b: ArchivedFile) => a.name === b.name && a.made === b.made;
  if (gone.length) await put(line, (one) => { one.files = one.files.filter((f) => !gone.some((g) => same(f, g))); });
  for (const { file, place, drop } of old) {
    const now = await read();
    if (shared.updating || shippingCard(id) || now.usual?.[id]?.hold || !now.archived?.[id]?.[key]?.files.some((f) => same(f, file))) return;
    if (isLocked(now, place, file)) continue;
    // One that somebody changed is theirs.
    if (!besides(now, line).some((f) => isOne(f, file))) await drop().catch((e) => { if (!(e instanceof Other)) throw e; });
    await put(line, (one) => { one.files = one.files.filter((f) => !same(f, file)); });
  }
  if (line.state?.stuck) await put(line, (one) => { delete one.stuck; });
}
