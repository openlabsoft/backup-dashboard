import { deletion, follow, placeTitle } from "./operations";
import { foldersOf } from "./folder-history";
import { isPre } from "./pre";
import fs from "node:fs/promises";
import path from "node:path";
import { actor } from "./actor";
import { backups as inBucket } from "./bucket";
import { isBackup, notCopying, storesOf } from "./copies";
import { depotViews } from "./depots";
import { afresh, copyThere, endOf, fileIn, inCloud, inStore, madeBy, nameAt, onDisk, onlyOurs, Other, pastOf, ready, type Seen, seen, sentOnly, STORE, untouched } from "./disk-files";
import { besides, diskId, isLast, short } from "./disk-view";
import { backups as inDrive } from "./drive";
import { ownSubs, refuse, storeFault } from "./store-fault";
import { list } from "./job-list";
import { checkCopyPath, dropGuest, GUEST } from "./guests";
import { daysOf, whereOf } from "./keep";
import { ALONE } from "./mark-words";
import { forgetMark, looksIn, refuseLocked } from "./file-marks";
import { FIRST_PLACE, only, type Place, placesOf, storeSubs, titleOf } from "./places";
import { removeFile } from "./remove-file";
import { type Card, confirmPlan, digest, type Listed, listedIn, marked, narrow, onlyListed, plan, preview, ruleOf, scope, verifyRemaining } from "./retention";
import { type Preview, previewSums } from "./retention-sums";
import { lookAgain, settlingRooms } from "./room";
import { PAGE } from "./pages";
import { fileOf, placeName } from "./steps";
import { addAct, read, readActs, readHistory, shared, update } from "./store";
import type { Job, LogEntry, StoreView } from "./types";
import { driveFolderId } from "./validate";
import { permanentName } from "./words";

// How much room the backups take, and the deleting of old ones. Only what this program made is looked at one by one: of everything else only the sum is told, never a name.
// Nothing is deleted here itself. That is done by remove-file.ts, and only after another look at whether everything in it is as the backup left it.

// The page takes them from here.
export type { CardView, DisksView, KeptView, OtherView, PlaceView, SpotView } from "./disk-view";

type FileView = { job: string; name: string; at: string; places: { id: string; bytes: number | null }[]; last: boolean }; // last: the newest one at some place, which stays
export type Row = { job: string; name: string; place?: string; bytes: number; state: "waits" | "gone" | "failed"; why?: string };
export type TaskView = { id: string; over: boolean; stops?: true; stopped?: true; rows: Row[] }; // stops: it can be stopped; stopped: it was, and what is left waits for nothing any more

// What can be named one by one: what is in the log and still there.
function filesOf(job: Job, log: LogEntry[], found: (Seen | undefined)[], index?: Map<string, Seen["kept"][number]>[]): FileView[] {
  if (job.method === "sync") return [];
  const places = placesOf(job), there = found.map((s) => s?.kept.filter((k) => !k.sync) ?? []);
  const newest = places.map(({ id }, i) => log.flatMap((e) => (e.ok && !e.gone ? nameAt(e, id) ?? [] : [])).find((name) => !isPre(name) && (index ? index[i].has(name) : there[i].some((k) => k.name === name))));
  const done = new Set<string>();
  const all: FileView[] = [];
  for (const e of log) {
    const name = e.ok && !e.gone && fileIn(e);
    if (!name || done.has(name)) continue;
    done.add(name);
    const its = places.flatMap(({ id }, i) => { const called = nameAt(e, id), k = index ? called && index[i].get(called) : there[i].find((one) => one.name === called); return k ? [{ id, bytes: k.bytes, last: newest[i] === called }] : []; });
    if (its.length) all.push({ job: job.id, name, at: e.at, places: its.map(({ id, bytes }) => ({ id, bytes })), last: its.some((one) => one.last) });
  }
  // The newest of all stays as well, wherever it is.
  const first = all.find(({ name }) => !isPre(name));
  if (first) first.last = true;
  return all;
}

// What one backup takes at one place. Wrong when it is not as the backup left it.
export async function verify(job: Job, place: Place, called: string, log: LogEntry[]): Promise<number> {
  const at = only(job, place), by = madeBy(log, place.id, called);
  if (at.depot?.previous?.length) {
    const matches: Job[] = [];
    for (const folder of foldersOf(at)) {
      const kept = await (folder.drive ? inCloud : onDisk)(folder, place.id, placesOf(job).length === 1, log);
      if (kept.some((k) => k.name === called)) matches.push(folder);
    }
    if (matches.length !== 1) throw new Error("백업 파일 확인 불가");
    const { dest, drive, depot } = matches[0];
    return verify(job, { id: place.id, dest, drive, depot }, called, log);
  }
  if (!by) throw new Error("없는 백업 파일");
  if (!place.drive) return untouched(path.join(place.dest, called), endOf(by, place.id), placesOf(job).length === 1 ? by.size : undefined);
  let bytes = 0;
  if (place.drive.s3) for (const b of await inBucket(at)) { if (!b.sync && b.name === called) bytes += await sentOnly(at, b); }
  else for (const b of await inDrive(at, driveFolderId(place.drive.folder))) {
    if (b.sync || !b.files.every((f) => f.name === called || (f.name.startsWith(`${called}.`) && /^\d{3}$/.test(f.name.slice(called.length + 1))))) continue;
    if (!b.whole) throw new Other();
    bytes += b.folder ? await onlyOurs(at, b.set, b.files[0].id) : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
  }
  return bytes;
}

// `strict`: also not when it is the newest at only one of its places.
// Looks at one backup at all of its places, anew each time: what it takes, or why it stays.
export async function look(id: string, name: string, strict = true, cleaning = false): Promise<{ entry: LogEntry; bytes: number }> {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const log = await readHistory(id), entry = log.find((e) => e.ok && !e.gone && fileOf(e.message) === name);
  if (!entry || job.method === "sync") throw new Error("없는 백업 파일");
  const places = placesOf(job), found = await afresh(job, log, cleaning);
  const file = filesOf(job, log, found).find((f) => f.name === name);
  if (!file) throw new Error("없는 백업 파일");
  if (strict && file.last) throw new Error("마지막 성공 백업은 삭제 불가");
  let bytes = 0;
  for (const place of places) {
    const called = nameAt(entry, place.id);
    if (called && file.places.some((p) => p.id === place.id)) bytes += await verify(job, place, called, log);
  }
  return { entry, bytes };
}

// One at a time. It goes on by itself, and the page asks how far it is: a big folder takes longer than an answer may.
let task: TaskView | undefined;
export const taskView = (id: string) => { if (task?.id !== id) throw new Error("없는 작업"); return task; };

// Only how far it is: there can be thousands of files. why: each reason once.
export type TaskSums = Omit<TaskView, "rows"> & { of: number; gone: number; failed: number; bytes: number; why: string[] };
export function taskSums(id: string): TaskSums {
  const { rows, ...its } = taskView(id), failed = rows.filter((r) => r.state === "failed");
  return { ...its, of: rows.length, gone: rows.filter((r) => r.state === "gone").length, failed: failed.length, bytes: rows.reduce((n, r) => n + (r.state === "gone" ? r.bytes : 0), 0), why: [...new Set(failed.flatMap((r) => r.why ?? []))].slice(0, PAGE) };
}

// What is deleted already stays deleted, and the one that is under way is finished.
export function stopTask(id: string) {
  const its = taskView(id);
  if (!its.over) its.stopped = true;
}

export const deleting = () => !!task && !task.over;
function begin(rows: Row[], work: (row: Row) => Promise<void>, about: { name?: string; from?: string } = { name: rows.length === 1 ? rows[0].name : undefined }) {
  if (task && !task.over) throw new Error("다른 백업 파일 삭제 중. 끝난 뒤 가능");
  const now: TaskView = { id: short(`${Date.now()} ${Math.random()}`), over: false, stops: true, rows };
  let at: string | undefined;
  task = now;
  follow({ pc: "", act: "delete", ...about }, () => deletion(rows, now.stopped, at));
  void (async () => {
    for (const row of rows) {
      if (now.stopped) break;
      await work(row).catch((e) => { row.state = "failed"; row.why = (e as Error).message; });
    }
    if (!rows.some((row) => row.state === "waits")) delete now.stopped; // it came too late
    try {
      if (rows.some((row) => row.state === "gone")) {
        // Start both readings before reporting completion, also when only copies were removed.
        lookAgain();
        const data = await read();
        await list(data);
        depotViews(data);
        await settlingRooms();
      }
    } catch (e) {
      console.error("disk refresh failed", e);
    } finally {
      seen.clear();
      now.over = true;
      at = new Date().toISOString();
      shared.changed?.();
    }
  })();
  return now;
}

// A retention preview never uses the display cache. The copy stores have one of their own, see below. Account for every stored
// snapshot exactly once before trusting the order, including names specific to a destination.
// `apart`: each of several places of a backup is a card of its own, so that each is counted by itself, and none is spared for being the last.
async function inventory(job: Job, locked = false, apart = false): Promise<Card[]> {
  const card = { id: job.id, name: job.name, config: digest([job.type, job.source, job.method, placesOf(job)]) };
  if (job.method === "sync") return [{ ...card, files: [], reason: "동기화는 정리 대상에서 제외" }];
  const incomplete = "저장 위치나 백업 파일 확인 불가. 정리 제외";
  try {
    notCopying(job.id);
    if (job.draft || (!locked && shared.active.has(job.id))) throw new Error(incomplete);
    const log = await readHistory(job.id), places = placesOf(job);
    const found = await Promise.all(places.map(async (p) => {
      if (p.placeOff) return { kept: [] };
      const one = only(job, p);
      if (!ready(one)) throw new Error(incomplete);
      const kept = await (p.drive ? inCloud : onDisk)(one, p.id, places.length === 1, log, undefined, true);
      if (kept.some((k) => k.sync || k.whole === false) || new Set(kept.map((k) => k.name)).size !== kept.length) throw new Error(incomplete);
      return { kept };
    }));
    const remaining = found.map(({ kept }) => new Map(kept.map((k) => [k.name, k])));
    const byName = new Map<string, LogEntry[]>();
    for (const entry of log) {
      const name = entry.ok && !entry.gone && fileOf(entry.message);
      if (!name) continue;
      const entries = byName.get(name);
      if (entries) entries.push(entry);
      else byName.set(name, [entry]);
    }
    const look = looksIn(await read());
    const files = filesOf(job, log, found, remaining).map(({ name, last }) => {
      const entries = byName.get(name)!;
      const at = entries.at(-1)!.at;
      const stamps = places.map(({ id }, i) => {
        const called = nameAt(entries[0], id);
        if (entries.some((e) => nameAt(e, id) !== called)) throw new Error(incomplete);
        const one = called && remaining[i].get(called);
        if (!called || !one) return null; // taken away there, or never brought: the list of the place is whole, so it is known
        if (!one.stamp) throw new Error(incomplete);
        remaining[i].delete(called);
        return { name: called, stamp: one.stamp, place: id, bytes: one.bytes, ...(look(job.id, id, called).lock && { lock: true as const }) };
      });
      return { name, last, at, stamps };
    });
    if (remaining.some((m) => m.size)) throw new Error(incomplete);
    const result: Card[] = apart && (places.length > 1 || job.placeId)
      ? places.map((p, i) => ({ ...card, store: titleOf(job, p.id), config: digest([card.config, p.id]), files: files.flatMap(({ at, stamps }) => (stamps[i] ? [{ ...stamps[i], at, last: false }] : [])) }))
      : [{ ...card, files: files.map(({ name, last, at, stamps }) => ({ name, last: last && !apart, at, stamp: digest(stamps.map((s) => s && [s.place, s.name, s.stamp])), bytes: stamps.some((s) => s?.bytes === null) ? null : stamps.reduce((n, s) => n + (s?.bytes ?? 0), 0), ...(stamps.some((s) => s?.lock) && { lock: true as const }) })) }];
    for (const one of result) plan(one, 1); // reject ambiguous creation times
    return result;
  } catch {
    return [{ ...card, files: [], reason: incomplete }];
  }
}

// The same of one copy store of a card: only what lies there, and nothing of it is counted for the places of the backup.
async function copied(job: Job, store: StoreView, locked = false, apart = false): Promise<Card> {
  const { depots, jobs } = await read(), depot = depots?.find((d) => d.id === store.depot?.id); // called as it is called everywhere, when it has a name
  const card = { id: job.id, name: job.name, store: depot?.name ? permanentName(depot.name) : store.title, config: digest([store.id, store.dest, storeSubs(job, store)]) };
  const fault = storeFault(job, store, jobs.filter((j) => j.id !== job.id));
  if (fault) return { ...card, files: [], reason: fault };
  try {
    notCopying(job.id);
    if (!locked && shared.active.has(job.id)) throw new Error("busy");
    const log = await readHistory(job.id), past = pastOf(job, await readActs()), missed: true[] = [];
    const found = await inStore(job, store.dest, ownSubs(job, store, past.names), log, past.ends, () => missed.push(true));
    if (missed.length) throw new Error("not read");
    const dates = new Map<string, string>();
    for (const e of log) if (e.ok) {
      for (const name of [fileOf(e.message), ...Object.values(e.names ?? {})]) if (name) dates.set(name, e.at);
    }
    const look = looksIn(await read());
    const files = found.flatMap(({ dir, kept }) => kept.map((k) => {
      if (!k.stamp || k.whole === false || (k.whole === undefined && !k.look)) throw new Error("not as it was copied");
      const at = dates.get(k.name);
      if (!at) throw new Error("not as it was copied");
      const place = `${STORE}${store.id} ${path.relative(store.dest, dir).split(path.sep).join("/")}`;
      return { name: k.name, at, last: false, stamp: k.stamp, bytes: k.bytes, place, ...(look(job.id, place, k.name).lock && { lock: true as const }) };
    })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), first = files.find((f) => !isPre(f.name));
    const result = { ...card, files: files.map((f) => ({ ...f, last: f === first && !apart })) }; // the newest one there stays
    plan(result, 1); // reject ambiguous creation times
    return result;
  } catch {
    return { ...card, files: [], reason: "저장소나 백업 파일 확인 불가. 정리 제외" };
  }
}

// The browser supplies file names, never the path or the account to delete from.
async function checkDisk(spot: string, job: Job, id: string) {
  const store = id.startsWith(STORE) ? storesOf(job.stores).find((s) => id.startsWith(`${STORE}${s.id} `)) : undefined;
  const place = store ? undefined : placesOf(job).find((p) => p.id === id);
  const dest = store?.dest ?? place?.dest;
  if (dest === undefined || await diskId(dest, place?.drive) !== spot) throw new Error("디스크 확인 불가");
  return store;
}

async function diskCards(jobs: Job[], spot: string, listed: Listed[]) {
  if (!listed?.length) throw new Error("디스크 확인 불가");
  const main = new Set<Job>(), copies = new Map<string, { store: StoreView; job: Job }>();
  for (const { job: id, place } of listed) {
    const job = jobs.find((one) => one.id === id);
    if (!job) throw new Error("디스크 확인 불가");
    if (placesOf(job).some((p) => p.id === place && p.placeOff)) continue;
    const store = await checkDisk(spot, job, place);
    if (store) copies.set(`${id} ${store.id}`, { store, job });
    else main.add(job);
  }
  const cards = await Promise.all([...main].map((job) => inventory(job, false, true)));
  const stores = await Promise.all([...copies.values()].map(({ store, job }) => copied(job, store, false, true)));
  return [...cards.flat(), ...stores];
}

// From how many stores something goes. One that several cards share counts once.
function storesIn(jobs: Job[], { cards }: Preview) {
  const byId = new Map(jobs.map((job) => [job.id, job])), all = new Set<string>();
  for (const { id, remove } of cards) for (const at of new Set(remove.map(({ place }) => place))) {
    const job = byId.get(id)!, places = placesOf(job);
    const its = at?.startsWith(STORE) ? storesOf(job.stores).find((one) => at.startsWith(`${STORE}${one.id} `)) : places.find((one) => one.id === at) ?? places[0];
    all.add(JSON.stringify(its?.depot ? [its.depot.id] : [id, at?.startsWith(STORE) ? its?.id : at]));
  }
  return all.size;
}

// `where` is mandatory, even for a preview. `free`: by a rule of the page for the disks, which spares nothing.
export async function retention(body: Record<string, unknown>, apply: boolean) {
  const where = whereOf(body?.where);
  if (body.free !== true) daysOf(body);
  const jobs = (await read()).jobs.filter((j) => !j.draft);
  const ids = jobs.map((j) => j.id), free = body.free === true;
  const listed = listedIn(body.listed), n = free ? ruleOf(body, ids, apply) : scope(body.n, body.ids, ids);
  if (listed) for (const job of jobs) for (const p of placesOf(job)) if (p.placeOff) listed.delete(JSON.stringify([job.id, p.id]));
  const spot = typeof body.spot === "string" ? body.spot : undefined;
  if (where === "spot" ? !spot || !free : body.spot !== undefined) throw new Error("디스크 확인 불가");
  const asSeen = (card: Card) => marked(card, spot ? listed : undefined);
  const cards = onlyListed((where === "spot" ? await diskCards(jobs, spot!, body.listed as Listed[]) : where === "copies"
    ? (await Promise.all(jobs.flatMap((job) => storesOf(job.stores).map((store) => copied(job, store, false, free))))).filter((c) => c.files.length || c.reason)
    : (await Promise.all(jobs.map((job) => inventory(job, false, free)))).flat()).map(asSeen), listed);
  if (!apply) {
    const result = free && !spot && body.counts === true && body.sums === true
      ? { token: "", cards: cards.map((card) => plan(card, n)) }
      : preview(actor(), cards, n, where, spot);
    const all: Preview = { ...result, where, ...(spot && { spot }), ...(free && { free }), ...(listed && { listed: true }) };
    if (body.sums !== true) return all;
    const its = previewSums(all, (id) => jobs.some((j) => j.id === id && j.method === "sync"), digest);
    return { ...its, sums: { ...its.sums, stores: storesIn(jobs, all) } };
  }
  const targets = confirmPlan(actor(), cards, n, body.token, body.confirmed, where, spot);
  if (!spot && targets.some(({ place }) => !!place?.startsWith(STORE) !== (where === "copies"))) throw new Error("저장소 선택 필요");
  if (free) targets.reverse(); // the oldest first
  if (!targets.length) throw new Error("삭제할 백업 파일 선택 필요");
  const stopped = new Set<Card>(), compared = new Set<Card>();
  return begin(targets.map((t): Row => ({ ...t, bytes: 0, state: "waits" })), async (row) => {
    const { place } = row, card = cards.find((c) => c.id === row.job && c.files.some((f) => f.name === row.name && f.place === place))!;
    if (stopped.has(card)) throw new Error("앞선 삭제 실패로 정리 중단");
    try {
      if (place?.startsWith(STORE)) {
        row.bytes = await dropCopy(row.job, place, row.name, async (job, store) => {
          if (spot) await checkDisk(spot, job, place);
          verifyRemaining(card, narrow(asSeen(await copied(job, store, true, free)), listed), n, row.name);
          // The newest one that stays has to be a backup in truth, not only by its name. Without an original it is known by its size and by when it came.
          const [stays] = compared.has(card) ? [] : plan(card, n).keep;
          if (stays?.place && await isBackup(job, await readHistory(job.id), path.join(store.dest, stays.place.slice(`${STORE}${store.id} `.length), stays.name)) === false) throw new Error("남길 파일이 원본과 다름. 정리 안 함");
          compared.add(card);
        });
        card.files = card.files.filter((f) => f.name !== row.name);
        row.state = "gone";
        return;
      }
      const before = async (job: Job) => {
        if (spot) await checkDisk(spot, job, place ?? FIRST_PLACE);
        const now = (await inventory(job, true, free)).find((one) => one.config === card.config);
        verifyRemaining(card, now ? narrow(asSeen(now), listed) : { ...card, files: [] }, n, row.name);
        // By the age the newest one stays: it has to be whole, or the last good one could go.
        const last = typeof n !== "number" && "days" in n && !compared.has(card) && now && asSeen(now).files.find((f) => f.newest), its = last && placesOf(job).find((p, i) => (last.place ? p.id === last.place : !i));
        if (last && its) await verify(job, its, last.name, await readHistory(job.id)).catch(() => { throw new Error("남길 파일이 원본과 다름. 정리 안 함"); });
        compared.add(card);
      };
      let bytes: number;
      if (place || spot) bytes = await dropAt(row.job, place ?? FIRST_PLACE, row.name, false, false, before);
      else {
        const it = await look(row.job, row.name, !free, true);
        await removeFile(row.job, it.entry, row.name, before);
        bytes = it.bytes;
      }
      card.files = card.files.filter((f) => f.name !== row.name);
      row.bytes = bytes;
      row.state = "gone";
    } catch (error) {
      stopped.add(card);
      throw error;
    }
  });
}

// Deletes one backup at one place, or with `every` at all of its places. Also the newest one: what stays is for the user to say.
export async function drop(id: string, place: string, name: string, every: boolean, single = false) {
  if (place.startsWith(GUEST)) return begin([{ job: id, name, bytes: 0, state: "waits" }], async (row) => { row.bytes = await dropGuest(place, single ? { id, name } : undefined); row.state = "gone"; });
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  return begin([{ job: id, name, bytes: 0, state: "waits" }], async (row) => {
    row.bytes = await (place.startsWith(STORE) ? dropCopy(id, place, name, undefined, false, single) : dropAt(id, place, name, single ? false : every, false, undefined, single));
    row.state = "gone";
  }, { name, from: placeTitle(job, place) });
}

// Several that were chosen on the page, each only where it lies. Every one is looked at as if it went alone, and one that has to stay does not keep the others.
const MOST = 2000;
export async function dropMany(files: unknown): Promise<TaskSums> {
  if (!Array.isArray(files) || !files.length || files.length > MOST || !files.every((f) => f && [f.id, f.place, f.name].every((one) => typeof one === "string" && one))) throw new Error("삭제할 백업 파일 선택 필요");
  const all = new Map((files as { id: string; place: string; name: string }[]).map(({ id, place, name }) => [JSON.stringify([id, place, name]), { job: id, place, name }]));
  const { id } = begin([...all.values()].map((one): Row => ({ ...one, bytes: 0, state: "waits" })), async (row) => {
    const place = row.place!;
    if (place.startsWith(GUEST)) {
      if (!(await read()).jobs.some((j) => j.id === row.job)) throw new Error(ALONE);
      row.bytes = await dropGuest(place, { id: row.job, name: row.name });
    } else row.bytes = await (place.startsWith(STORE) ? dropCopy(row.job, place, row.name) : dropAt(row.job, place, row.name, false));
    row.state = "gone";
  });
  return taskSums(id);
}

// `held`: by a move, which has the backup for itself already.
export async function dropAt(id: string, at: string, name: string, every: boolean, held = false, before?: (job: Job) => Promise<void>, protectLast = false): Promise<number> {
  const job = (await read()).jobs.find((j) => j.id === id), place = job && placesOf(job).find((p) => p.id === at);
  if (!place || job.method === "sync") throw new Error("없는 백업 파일");
  if (!held) notCopying(id);
  if (!held && shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const log = await readHistory(id), found = await afresh(job, log, !!before);
  // As it is called in the log, where it goes by its name at the first place that got it.
  const entry = log.find((e) => e.ok && !e.gone && nameAt(e, at) === name && fileOf(e.message)), main = entry && fileOf(entry.message)!;
  if (!main || !found[placesOf(job).findIndex((p) => p.id === at)].kept.some((k) => !k.sync && k.name === name)) throw new Error("없는 백업 파일");
  await refuseLocked({ job: id, place: at, name });
  if (protectLast && isLast(job, log, found, at, name)) throw new Error("마지막 성공 백업은 삭제 불가");
  const others = besides(job, log, found, at, name);
  if (every) { const { entry: its, bytes } = await look(id, main, false); await removeFile(id, its, main); return bytes; }
  const bytes = await verify(job, place, name, log);
  // Only at this place: the entry in the log stays as long as the backup is somewhere.
  if (others.length || (before && placesOf(job).some((p) => p.placeOff && nameAt(entry, p.id)))) await removeFile(id, { ...entry, message: "", names: { [at]: name } }, `${name} (${placeName(job, at)})`, before, held);
  else await removeFile(id, { ...entry, names: { [at]: name } }, name, before, held);
  return bytes;
}

// What was copied to a copy store. remove-file.ts knows only the places of a backup.
export async function dropCopy(id: string, at: string, name: string, before?: (job: Job, store: StoreView) => Promise<void>, held = false, single = false): Promise<number> {
  const { jobs } = await read(), job = jobs.find((j) => j.id === id), store = storesOf(job?.stores).find((s) => at.startsWith(`${STORE}${s.id} `));
  if (!job || !store) throw new Error("없는 백업 파일");
  if (!held) notCopying(id);
  if (!held && shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  refuse(job, store, jobs);
  shared.active.add(id); // nothing is copied there meanwhile
  try {
    await before?.(job, store);
    await refuseLocked({ job: id, place: at, name });
    const { file, bytes } = await copyThere(job, store, at, name, single);
    if (single) await checkCopyPath(store.dest, file);
    await fs.rm(file, { recursive: true, force: true, maxRetries: 3 });
    await update((d) => { forgetMark(d, { job: id, place: at, name }); addAct(d, job, `백업 파일 삭제 ${name} (${store.title})`); });
    return bytes;
  } finally {
    if (!held) shared.active.delete(id);
    shared.changed?.();
  }
}
// Deletes it there, once it has arrived.
export const leave = (id: string, from: string, name: string) => (from.startsWith(STORE) ? dropCopy(id, from, name) : dropAt(id, from, name, false)).finally(() => seen.clear());
