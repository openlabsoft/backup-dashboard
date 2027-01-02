import fs from "node:fs/promises";
import path from "node:path";
import { notCopying } from "./copies";
import { key, titled, within } from "./depot-place";
import { seen } from "./disk-files";
import { backupsUnder, known, lookAt, shelfOf, stale, takeOf } from "./explore";
import type { ExploreCheck, ExploreEntry, ExploreFolder, ExploreGoal, ExploreItem, ExploreStep } from "./explore-types";
import { inStore, realOf, storeIn } from "./explore-path";
import { dropEmpty, FILLED, hollow } from "./explore-empty";
import { folderName, folderPath } from "./folder-name";
import { rootOf } from "./guests";
import { OUT } from "./outs";
import { placesOf, STORE_PLACE, storeSub, storeSubs } from "./places";
import { storePath } from "./store-path";
import { addAct, type Data, read, shared, update } from "./store";
import type { Job } from "./types";

// Moving, copying and renaming for the backup file explorer. A backup file is never touched here: the page sends each of them the way a card does, see disk-moves.ts. Here it is found out what there is to send, and folders get another path.
type Body = Record<string, unknown>;
type Shelf = NonNullable<Awaited<ReturnType<typeof shelfOf>>>;
const MANY = 5000; // files at once
const INSIDE = "자기 안으로는 이동과 복사 불가", WHOLE = "클라우드 폴더는 폴더째 이동, 복사, 삭제 불가", OUTSIDE = "저장소 밖은 보기만 가능", OVERLAPS = "백업 카드의 원본이나 저장 위치와 겹치는 폴더";
const text = (value: unknown) => (typeof value === "string" ? value : "");
const isCloud = (at: string) => at.startsWith("cloud:");
const under = (at: string, top: string) => key(realOf(at)).startsWith(key(realOf(top))); // or the same
const same = (a: string, b: string) => key(realOf(a)) === key(realOf(b));
const slashed = (at: string) => at.split(path.sep).join("/");
const joined = (...parts: string[]) => parts.filter(Boolean).join("/");
const there = (at: string) => fs.lstat(realOf(at)).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; return null; });
function pathsIn({ paths }: Body) {
  if (!Array.isArray(paths) || !paths.length || paths.length > MANY || !paths.every((one) => typeof one === "string" && one)) throw new Error("선택한 것 없음");
  const all = [...new Set(paths as string[])];
  return all.filter((at) => !all.some((other) => other !== at && !isCloud(at) && !isCloud(other) && under(at, other))); // one in a chosen folder goes with that
}

// The folders in which a card keeps copies, and those that it saves to.
const copiesOf = (job: Job) => (job.stores ?? []).flatMap((s) => (s.dest ? storeSubs(job, s).map((sub) => path.join(s.dest, sub)) : []));
const savesOf = (job: Job) => placesOf(job).flatMap((p) => (p.dest ? [p.dest] : []));
const usersOf = (jobs: Job[], at: string) => (isCloud(at) ? [] : jobs.filter((job) => [...copiesOf(job), ...savesOf(job)].some((dir) => under(dir, at))));

async function goalOf(to: string, shelf: Shelf | undefined): Promise<ExploreGoal> {
  if (!shelf && isCloud(to)) return { no: OUTSIDE, title: (await lookAt(to)).name, sub: "", homes: {}, free: null };
  if (!shelf) {
    const at = realOf(to), room = await fs.statfs(at).catch(() => null);
    return { no: OUTSIDE, out: await takeOf(await known(), at), title: path.basename(at) || at, sub: "", homes: {}, free: room && room.bavail * room.bsize };
  }
  const { no, sub, depot: id, job, store, drive, root } = shelf, data = await read(), depots = data.depots ?? [], homes: Record<string, string> = {};
  const depot = depots.find((d) => d.id === id);
  for (const one of data.jobs) for (const s of one.stores ?? []) if (id ? s.depot?.id === id : one.id === job && s.id === store) homes[one.id] = storeSub(one, s);
  for (const one of data.cardClouds ?? []) if (id && one.tail && one.link === id) homes[one.owner] = one.tail.sub;
  if (depot) for (const one of data.guests ?? []) if (one.root === rootOf(depot)) homes[one.job.id] ??= one.sub;
  const entry = await lookAt(to), room = drive ? null : await fs.statfs(root).catch(() => null);
  return { no, title: sub ? entry.name : depot ? titled(depots, depot) : entry.store?.name || entry.name, ...(id && { depot: id }), ...(job && { job }), ...(store && { store }), ...(drive && { cloud: { kind: drive.s3?.kind ?? "google" } }), sub, homes, free: room && room.bavail * room.bsize };
}

export async function checkAll(body: Body): Promise<ExploreCheck> {
  const to = text(body.to), shelf = to ? await shelfOf(to) : undefined, goal = to ? await goalOf(to, shelf) : undefined, { jobs } = await read();
  const items: ExploreItem[] = [], folders: ExploreFolder[] = [], local = shelf && !shelf.no && !shelf.drive ? shelf : undefined;
  const add = async (entry: ExploreEntry, rel: string, of?: string) => {
    const item: ExploreItem = { entry, rel, ...(of && { of }) }, { file } = entry;
    items.push(item);
    if (file && goal?.out === "") {
      const at = path.join(realOf(to), rel, file.name), stat = await there(at);
      if (!isCloud(entry.path) && same(at, entry.path)) item.here = true;
      else if (stat) item.there = { bytes: stat.isFile() ? stat.size : null, at: stat.mtime.toISOString() };
      return;
    }
    if (!file || !goal || goal.no) return;
    // In a cloud, and of another PC, each has its one place in a store.
    if (shelf?.drive || file.guest) { if (file.depot && file.depot === goal.depot) item.here = true; return; }
    const sub = joined(goal.sub, rel) || goal.homes[file.card.id];
    if (!local || !sub) return;
    const at = path.join(local.root, sub, file.name);
    if (!isCloud(entry.path) && same(at, entry.path)) { item.here = true; return; }
    const stat = await there(at);
    if (stat) item.there = { bytes: stat.isFile() ? stat.size : null, at: stat.mtime.toISOString() };
  };
  for (const at of body.paths === undefined ? [] : pathsIn(body)) {
    const entry = await lookAt(at);
    if (!entry.folder) { await add(entry, ""); continue; }
    const no = { ...entry.no };
    if (isCloud(at)) no.move = no.copy = no.delete ||= WHOLE;
    if (to && !isCloud(at) && !isCloud(to) && under(to, at)) no.move = no.copy = INSIDE;
    const one: ExploreFolder = { path: at, name: entry.name, files: 0, bytes: 0, cards: usersOf(jobs, at).map(({ id, name, type }) => ({ id, name, type })), ...(entry.store && { store: entry.store }), no };
    folders.push(one);
    if (no.move && no.copy && no.delete) continue;
    const { files } = await backupsUnder(at);
    if (items.length + files.length > MANY) throw new Error(`한 번에 ${MANY}개까지`);
    one.files = files.length;
    one.bytes = files.reduce((n, file) => n + (file.bytes ?? 0), 0);
    for (const file of files) await add(file, isCloud(at) ? "" : slashed(path.join(entry.name, path.relative(realOf(at), path.dirname(realOf(file.path))))), at);
    if (local && !no.move && await isSwift(at, local, entry.name)) one.swift = true;
  }
  if (goal?.out === "") goal.alone = await leftAlone(items);
  return { items, folders, ...(goal && { goal }) };
}

// The cards of these files that have no other backup in any store.
async function leftAlone(items: ExploreItem[]) {
  const g = await known(), held = [...g.files.values()].flatMap((one) => [one, ...one.also ?? []]), idOf = ({ card, place, name }: NonNullable<ExploreEntry["file"]>) => JSON.stringify([card.id, place, name]);
  const gone = new Set(items.flatMap(({ entry: { file } }) => (file ? [idOf(file)] : []))), cards = new Map(items.flatMap(({ entry: { file } }) => (file && !file.place.startsWith(OUT) ? [[file.card.id, file.card.name] as const] : [])));
  for (const { file } of [...held, ...[...g.clouds.values()].flat()]) if (!gone.has(idOf(file))) cards.delete(file.card.id);
  return [...cards.values()];
}

// A folder that stays in its store only gets another path: nothing has to be copied.
async function isSwift(at: string, to: Shelf, name: string) {
  const from = await shelfOf(at);
  return !!from?.depot && !!from.sub && from.depot === to.depot && from.role === "permanent" && !from.drive && !(await there(path.join(to.root, to.sub, name)));
}

// What becomes of the folders. deletes: who asks may also delete, which moving takes.
export async function carryAll(body: Body, deletes: boolean): Promise<{ ok: true }> {
  const move = body.move === true, to = text(body.to), all = pathsIn(body);
  if (move && !deletes) throw new Error("삭제 권한 없음");
  if (!to && !move) throw new Error("놓을 폴더 필요");
  const shelf = to ? await shelfOf(to) : undefined;
  const out = to && !shelf && !isCloud(to) ? await takeOf(await known(), realOf(to)) : undefined; // why no backup file goes there, outside of the stores
  if (to && out !== "" && (!shelf || shelf.no || shelf.drive)) throw new Error(shelf?.no || out || OUTSIDE);
  try {
    for (const raw of all) {
      const at = realOf(raw);
      if (isCloud(at)) throw new Error(WHOLE);
      if (to && under(to, at)) throw new Error(INSIDE);
      if (!await there(at)) continue;
      const entry = await lookAt(raw), from = await shelfOf(raw), no = entry.no?.[!to ? "delete" : move ? "move" : "copy"];
      if (!to) {
        // The one that holds nothing at all, in a store or not. Only folders, hidden files and links count as something here.
        if (entry.folder && await hollow(at) === "empty") { if (no) throw new Error(no); await dropEmpty(at); continue; }
        if (!from) throw new Error(entry.folder && no === OUTSIDE ? FILLED : no || FILLED);
      }
      // Its files are gone by now, so it can be empty. Then nothing in it speaks against it.
      const empty = typeof entry.inside === "object" && !entry.inside.backups && !entry.inside.others;
      if (!entry.folder || !from?.sub) throw new Error(no || OUTSIDE);
      if (no && !empty) throw new Error(no);
      if (shelf && move && !empty && await isSwift(raw, shelf, entry.name)) { await settle(raw, joined(shelf.sub, entry.name)); continue; }
      const files = (await backupsUnder(at)).files.map((file) => realOf(file.path)), dirs = await foldersIn(at, files);
      // A store that is only for one card has no folder but that of the card.
      if (shelf?.depot) for (const dir of dirs) {
        const sub = joined(shelf.sub, slashed(path.join(entry.name, path.relative(at, dir))));
        if (!await storePath(shelf.root, sub, true)) await fs.mkdir(path.join(shelf.root, sub));
      }
      if (!move) continue;
      // Only what is empty goes: whatever could not be sent keeps its folder, and no card loses the one that it saves to.
      const data = await read(), stay = [...data.jobs.flatMap((j) => [...savesOf(j), ...(j.stores ?? []).map((s) => s.dest)]), ...(data.depots ?? []).map((d) => d.dest)].filter(Boolean);
      for (const dir of dirs.toReversed()) {
        if (stay.some((one) => under(one, dir))) continue;
        await fs.rmdir(dir).catch((e: NodeJS.ErrnoException) => { if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes(e.code ?? "")) throw e; });
      }
    }
  } finally { told(); }
  return { ok: true };
}
const told = () => { stale(); seen.clear(); shared.changed?.(); };

// It and all folders in it, each before those that it holds. A backup that is a folder is a file here.
async function foldersIn(top: string, files: string[]) {
  const all = [top], known = new Set(files.map(key));
  for (const dir of all) for (const one of await fs.readdir(dir, { withFileTypes: true })) if (one.isDirectory() && !known.has(key(path.join(dir, one.name)))) all.push(path.join(dir, one.name));
  return all;
}

// Why a folder cannot get that path.
function against(d: Data, at: string, to: string) {
  if (d.jobs.some((j) => [j.source, ...j.also ?? [], j.tempDir, j.preTemp, ...savesOf(j)].some((one) => one && (within(one, at) || within(one, to))))) return OVERLAPS;
  return [...d.depots ?? [], ...d.jobs.flatMap((j) => j.stores ?? [])].some((s) => s.dest && under(s.dest, at)) ? "안에 저장소가 있는 폴더" : "";
}
// Gives a folder of a store for all another path in that store. Every card that has files in it goes on with them there.
async function settle(raw: string, wanted: string): Promise<string> {
  const at = realOf(raw), shelf = await shelfOf(raw);
  if (!shelf?.depot || !shelf.sub || shelf.drive || shelf.role !== "permanent") throw new Error("공용 영구 저장소 안의 폴더만 가능");
  if (folderPath(wanted) !== wanted) throw new Error("잘못된 폴더 이름");
  const { root, sub, depot } = shelf, to = path.join(root, wanted), { files } = await backupsUnder(raw), data = await read(), no = against(data, at, to);
  if (no) throw new Error(no);
  const every = (d: Data) => [...d.jobs, ...(d.trash ?? []).map((t) => t.job)], moved = (one: string) => path.join(to, path.relative(at, one));
  const mine = new Set([...files.flatMap(({ file }) => file?.card.id ?? []), ...every(data).filter((j) => copiesOf(j).some((dir) => under(dir, at))).map((j) => j.id)]);
  for (const id of mine) { notCopying(id); if (shared.active.has(id)) throw new Error("백업 중. 끝난 뒤 가능"); }
  for (const id of mine) shared.active.add(id);
  try {
    // The same name in other letters is the same folder.
    if (!same(at, to) && await storePath(root, wanted, true)) throw new Error("같은 이름의 폴더가 있음");
    const stat = await fs.lstat(at);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(OUTSIDE);
    await fs.rename(at, to);
    try {
      await update((d) => {
        if (against(d, at, to)) throw new Error("그 사이에 저장소가 바뀜");
        for (const job of every(d)) {
          let changed = false;
          for (const { id: store, dest, depot: link } of job.stores ?? []) {
            if (!link || !dest || !under(at, dest)) continue;
            const turn = (one: string) => (under(path.join(dest, one), at) ? slashed(path.relative(dest, moved(path.join(dest, one)))) : one);
            const now = turn(link.sub), before = link.previous?.map((p) => ({ ...p, sub: turn(p.sub) }));
            const lay = `${STORE_PLACE}${store} `;
            for (const mark of d.marks ?? []) if (mark.job === job.id && mark.place.startsWith(lay)) mark.place = lay + turn(mark.place.slice(lay.length));
            if (now !== link.sub) { link.sub = now; link.manual = true; changed = true; }
            if (before?.some((p, i) => p.sub !== link.previous![i].sub)) { link.previous = before; changed = true; }
            // Files that were only known to lie there by what the card was once called.
            if (link.id === depot) for (const { file, path: lay } of files) {
              if (file?.card.id !== job.id || file.guest) continue;
              const its = slashed(path.relative(dest, path.dirname(moved(realOf(lay)))));
              if (![link, ...link.previous ?? []].some((one) => same(path.join(dest, one.sub), path.join(dest, its)))) { link.previous = [...link.previous ?? [], { sub: its }]; changed = true; }
            }
          }
          if (changed) addAct(d, job, `영구 저장소 폴더 변경 ${sub} → ${wanted}`);
        }
        const roots = new Set((d.depots ?? []).filter((s) => s.copy && !s.drive && s.dest && same(s.dest, root)).map(rootOf));
        for (const one of d.guests ?? []) if (roots.has(one.root) && under(path.join(root, one.sub), at)) one.sub = slashed(path.relative(root, moved(path.join(root, one.sub))));
      });
    } catch (e) { await fs.rename(to, at); throw e; }
  } finally { for (const id of mine) shared.active.delete(id); told(); }
  return storeIn(raw) ? inStore(storeIn(raw)!, to) : to;
}

export async function rename(body: Body): Promise<ExploreStep> {
  const at = text(body.path), entry = await lookAt(at), name = folderName(body.name), shelf = await shelfOf(at);
  if (entry.no?.rename) throw new Error(entry.no.rename);
  if (!entry.folder || !shelf) throw new Error(OUTSIDE);
  return { path: name === entry.name ? at : await settle(at, joined(...shelf.sub.split("/").slice(0, -1), name)), name };
}
