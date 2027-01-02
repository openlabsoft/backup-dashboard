import fs from "node:fs/promises";
import path from "node:path";
import { storeDir } from "./copies";
import { key } from "./depot-place";
import { inOrder } from "./disk-files";
import { diskId } from "./disk-view";
import { type Ground, known } from "./explore";
import { cloudTakes, locOf, whyNot } from "./explore-cloud";
import type { ExploreFile } from "./explore-types";
import { STORE_PLACE, placesOf } from "./places";
import { MARKER } from "./status";
import { preJob } from "./pre";
import { needsTemp } from "./steps";
import { type Data, tempOf } from "./store";
import type { Drive, Job, Sum, Took } from "./types";

// What the folders of a card take up: all that is in them, whoever put it there, with the folders below. Links are not followed.
// It is counted behind the scenes, once for all cards with the same folder. What was known is told until the new number is there.
// idle: ms of the count in which nothing was read. What of it is a backup file is told by the records, as in the explorer, and never by a name. backups: by whom they belong to, for the folder can be that of several cards or stores.
type Kinds = { backups: { of: ExploreFile[]; sum: Sum }[]; ours: Sum; others: Sum };
type Counted = { files: number; bytes: number; missed?: true; own?: Map<string, Sum>; kinds?: Kinds; idle?: number } | { no: string } | "none";
type Count = { at: number; took: number; going: boolean; again: boolean; value?: Counted };
const counts = new Map<string, Count>(), FRESH = { here: 2000, cloud: 60_000 }; // ms in which the same number is good enough
const AT_ONCE = 2, waiting: (() => void)[] = [];
let going = 0;

const none = (): Sum => ({ files: 0, bytes: 0 });
function sorter() {
  const kinds: Kinds = { backups: [], ours: none(), others: none() }, by = new Map<string, Sum>();
  return { kinds, put: (size: number, of: ExploreFile[] | "ours") => {
    let sum = of === "ours" ? kinds.ours : kinds.others;
    if (of !== "ours" && of.length) {
      const id = JSON.stringify(of.map(({ card, place, depot }) => [card.id, place, depot]));
      if (!by.has(id)) { by.set(id, none()); kinds.backups.push({ of, sum: by.get(id)! }); }
      sum = by.get(id)!;
    }
    sum.files++;
    sum.bytes += size;
  } };
}
const ofFile = (g: Ground, at: string) => { const held = g.files.get(key(at)); return held && [held, ...held.also ?? []].map(({ file }) => file); };
const JUST = 60_000, LATER = 1500; // ms: what was written just now may not be in the records yet, and is looked up once more after LATER

// The folder in the temporary one that is only for one card.
const OWN = "backup-dashboard-";
export async function folderTakes(top: string, sorts = false): Promise<Counted> {
  const g = sorts ? await known(1000).catch(() => undefined) : undefined, { kinds, put } = sorter(), news: { at: string; size: number }[] = [];
  const its = { files: 0, bytes: 0, own: new Map<string, Sum>() } as Exclude<Counted, string | { no: string }>;
  for (const folders = [{ at: top, mine: undefined as Sum | undefined, of: g && ofFile(g, top) }]; folders.length;) {
    const { at, mine, of } = folders.pop()!;
    let all;
    try { all = await fs.readdir(at, { withFileTypes: true }); } catch (e) {
      const { code } = e as NodeJS.ErrnoException;
      if (at === top) return code === "ENOENT" ? "none" : { no: code === "ENOTDIR" ? "폴더가 아님" : "폴더를 읽을 수 없음" };
      if (code !== "ENOENT") its.missed = true; // one that went away meanwhile takes nothing
      continue;
    }
    const files: string[] = [];
    for (const one of all) {
      const below = path.join(at, one.name);
      if (one.isFile()) files.push(below);
      else if (one.isDirectory()) {
        const sum = at === top && one.name.startsWith(OWN) ? { files: 0, bytes: 0 } : mine;
        if (sum && sum !== mine) its.own!.set(one.name.slice(OWN.length), sum);
        folders.push({ at: below, mine: sum, of: of ?? (g && ofFile(g, below)) });
      }
    }
    for (const [i, got] of (await inOrder(files, (file) => fs.stat(file).then((s) => ({ size: s.size, at: Math.max(s.ctimeMs, s.birthtimeMs) }), (e) => (e.code === "ENOENT" ? null : { size: -1, at: 0 })))).entries()) {
      if (got === null) continue;
      const { size } = got, whose = of ?? (g && ofFile(g, files[i]));
      if (size < 0) its.missed = true;
      for (const sum of mine ? [its, mine] : [its]) { sum.files++; sum.bytes += Math.max(0, size); }
      if (!whose && path.basename(files[i]) !== MARKER && Date.now() - got.at < JUST) news.push({ at: files[i], size });
      else put(Math.max(0, size), whose ?? (path.basename(files[i]) === MARKER ? "ours" : []));
    }
  }
  if (g) {
    if (news.length) { its.idle = LATER; await new Promise((done) => setTimeout(done, LATER)); }
    const now = news.length ? await known(0).catch(() => g) : g;
    // A backup that is a folder is known by that folder.
    for (const { at, size } of news) { let of; for (let up = at; !of && up.length >= top.length; up = path.dirname(up)) of = ofFile(now, up); put(Math.max(0, size), of ?? []); }
    its.kinds = kinds;
  }
  return its;
}

async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (going >= AT_ONCE) await new Promise<void>((go) => waiting.push(go)); else going++;
  try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else going--; }
}
// wait: somebody waits for a number that is being counted. Only without it is one that is known counted anew.
function look(id: string, fresh: number, wait: boolean, work: () => Promise<Counted>): Count {
  let its = counts.get(id);
  if (!its) { if (counts.size > 2000) counts.clear(); counts.set(id, its = { at: 0, took: 0, going: false, again: false }); }
  const mine = its, now = Date.now();
  const begin = () => {
    mine.going = true;
    void turn(async () => { mine.at = Date.now(); mine.again = false; return work(); }).catch((e): Counted => ({ no: e instanceof Error ? e.message : "용량 확인 실패" })).then((value) => {
      mine.value = value;
      mine.took = Date.now() - mine.at - (typeof value === "object" && "idle" in value ? value.idle ?? 0 : 0);
      if (mine.again) begin(); else mine.going = false;
    });
  };
  if (mine.going) { if (!wait && mine.at && now - mine.at > 500) mine.again = true; } // what changed since it began may be missing in it
  else if (!mine.value || (!wait && now - mine.at > Math.max(fresh, mine.took * 6))) begin();
  return mine;
}

// job: of which card its share is told, in the temporary folder
// line: the one of this card that it is told for, and the shared store there
function told({ going: again, value }: Count, job: string, cards: number, line?: { job: string; id: string; depot?: string }): Took {
  const more = { ...(again && { again: true as const }), ...(cards > 1 && { cards }) };
  if (!value) return { state: "looks" };
  if (value === "none") return { state: "none", ...more };
  if ("no" in value) return { state: "unknown", no: value.no, ...more };
  const { files, bytes, missed, own, kinds } = value, sumOf = (all: Kinds["backups"]) => all.reduce((n, { sum }) => ({ files: n.files + sum.files, bytes: n.bytes + sum.bytes }), none());
  const isMine = ({ card, place, copy, depot }: ExploreFile) => card.id === line?.job && (place === line.id || place.startsWith(`${line.id} `) || (copy && line.id.startsWith(STORE_PLACE) && !!depot && depot === line.depot));
  const split = line && kinds && { backups: sumOf(kinds.backups), mine: sumOf(kinds.backups.filter(({ of }) => of.some(isMine))), ours: kinds.ours, others: kinds.others };
  return { state: "done", files, bytes, ...more, ...(missed && { missed }), ...split, ...(job && own && { own: own.get(job) ?? { files: 0, bytes: 0 } }) };
}

type Room = { id: string; at: string; drive?: Drive; depot?: string };
const idOf = async ({ at, drive }: Room) => (drive ? `cloud ${locOf(await diskId("", drive), drive.s3?.kind ?? "google", drive.folder)}` : at && key(at));
async function inCloud(drive: Drive, id: string): Promise<Counted> {
  const spot = await diskId("", drive), loc = locOf(spot, drive.s3?.kind ?? "google", drive.folder), g = await known(1000).catch(() => undefined), { kinds, put } = sorter();
  const its = await cloudTakes(drive, id, spot, loc, g, put);
  return its === "none" || !g || g.waiting.size ? its : { ...its, kinds }; // waiting: not all of its files are known yet
}
// By what its lines are known: "temp", the id of a place, "store <id>".
export async function takes(job: Job, data: Data, wait: boolean): Promise<Record<string, Took>> {
  const found: Record<string, Took> = {}, rooms = (j: Job): Room[] => [...placesOf(j).map((p) => ({ id: p.id, at: p.dest, drive: p.drive })), ...(j.stores ?? []).map((s) => ({ id: STORE_PLACE + s.id, at: s.dest && storeDir(j, s), drive: undefined, depot: s.depot?.id })),
    ...(data.cardClouds ?? []).flatMap((s) => { const depot = s.owner !== j.id ? undefined : s.link ? data.depots?.find((d) => d.id === s.link) : s; return depot?.drive ? [{ id: STORE_PLACE + depot.id, at: "", drive: depot.drive, depot: depot.id }] : []; })];
  const live = data.jobs.filter((j) => !j.draft), users = new Map<string, number>();
  for (const j of live) for (const id of new Set(await Promise.all(rooms(j).map(idOf)))) users.set(id, (users.get(id) ?? 0) + 1);
  if (needsTemp(job)) {
    const at = tempOf(job), its = told(look(key(at), FRESH.here, wait, () => folderTakes(at)), job.id, live.filter((j) => needsTemp(j) && key(tempOf(j)) === key(at)).length);
    found.temp = its;
  }
  const pre = preJob(job);
  if (needsTemp(pre) && (job.preTemp || !needsTemp(job))) { const at = tempOf(pre); found.preTemp = told(look(key(at), FRESH.here, wait, () => folderTakes(at)), job.id, live.filter((j) => needsTemp(j) && key(tempOf(j)) === key(at)).length); }
  for (const room of rooms(job)) {
    const { id, at, drive, depot } = room, no = drive && whyNot(drive);
    if (drive ? !drive.folder : !at) continue;
    if (no) { found[id] = { state: "unknown", no }; continue; }
    const same = await idOf(room);
    found[id] = told(look(same, drive ? FRESH.cloud : FRESH.here, wait, () => (drive ? inCloud(drive, same) : folderTakes(at, true))), "", users.get(same) ?? 0, { job: job.id, id, depot });
  }
  return found;
}
