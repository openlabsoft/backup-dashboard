import { createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { accountMail } from "./cloud-accounts";
import { storesOf } from "./copies";
import { allStores, titled } from "./depot-place";
import { copiedFrom, inStore, madeBy, onDisk, pastOf, seen, type Kept } from "./disk-files";
import { markOf, recentLook } from "./file-eggs";
import { formAt, type Form } from "./file-kind";
import { looksIn } from "./file-marks";
import { guestAt, guestsNow, GUEST } from "./guests";
import { osLanguage } from "./languages";
import { mask } from "./log";
import { isListed, STORE_PLACE, only, placesOf, titleOf, type Place } from "./places";
import { isPre } from "./pre";
import { ownSubs } from "./store-fault";
import { recentEggs, type RecentRow } from "./recent-eggs";
import { virtualEggs } from "./virtual/disks";
import { mailOn } from "./virtual-id";
import { storedNow } from "./plans";
import { addOut, addRun, noSum, runningStart, runsOf, type Sum as RunSum } from "./run-sums";
import { joinStored, type Stored } from "./stored-log";
import { QUEUED } from "./status";
import { type KeptThere, withArchive } from "./relay-archive";
import { type CardFiles, fileEgg, kindOf, listOf, MOST_FILES, type EggLook } from "./relay-eggs";
import { virtualId, virtualPart, virtualPcs, type VirtualPart } from "./relay-virtual";
import { copiesOf, depotsOf, visitors } from "./virtual/stores";
import { recordsOn } from "./virtual/others";
import { addCopies, noCopies } from "./virtual/copied";
import { copiedOf, isLost, keptOf, logOf, subOf } from "./virtual/world";
import { bucketOf, fileOf, stepText } from "./steps";
import { readActs, readHistory, shared, type Data } from "./store";
import { GONE } from "./sync";
import type { Act, Depot, DepotView, Job, JobView, LogEntry, Look } from "./types";
import { restoreText } from "./words";

export const safe = (text: string, fallback: string) => /[\\/@]|\b\d+(?:\.\d+){3}\b|\b(?:[\w-]+\.)+[a-z]{2,}\b/i.test(text) ? fallback : mask(text);
// A name that a person gave to a store is told as it is, unless it is a path or an address.
const givenName = (text?: string) => !text?.trim() || /^[\\/]|\b[a-z]:[\\/]|\\\\|:\/\/|\S@\S|\b\d+(?:\.\d+){3}\b/i.test(text) ? undefined : mask(text.trim());
export const nameOf = (text: string) => /[\\/@]|\b\d+(?:\.\d+){3}\b/.test(text) ? "Backup" : mask(text);

export function part<T>(all: T[], page: number, size = 10) {
  const pages = Math.max(1, Math.ceil(all.length / size));
  if (page > pages) throw Error();
  return { page, pages, total: all.length, data: all.slice((page - 1) * size, page * size) };
}

// An identifier is not authority. Recreate it from the current inventory for every operation.
const fileKey = randomBytes(32);
export const fileTag = (parts: unknown) => createHmac("sha256", fileKey).update(JSON.stringify(parts)).digest("base64url");
const generations = new WeakMap<object, string>();
function generation(key: object) {
  if (!generations.has(key)) generations.set(key, randomBytes(16).toString("hex"));
  return generations.get(key)!;
}
export type SourceFile = { fid: string; id: string; from: string; name: string; at?: string; bytes: number | null; virtual: boolean; other?: true; depot?: string };
export type EggSource = SourceFile & { dir?: string; permanent: boolean; kind: string; title: string; form: Form; durationMs?: number; sync: boolean; account?: string; bucket?: string } & Look; // account: whose the cloud is, where that is known; bucket: of a cloud without an account
type FileRow = EggLook & Look & { fid: string; cardId: string; name: string; at: string | null; size: number | null; place: string; card: string; permanent: boolean;
  own: string; store: string; nth?: number }; // own, store: the kind and the id of the one place where this file lies; nth: the number of its backup, the same for each of its files
type Group = { id: string; name: string; kind: string; permanent?: boolean; rows: FileRow[] };
// The files of the backup stores and those of the permanent stores.
export type Side = "backup" | "permanent";
type Sum = { count: number; size: number; stores?: number };
export type Sides = Record<Side, Sum>;
type LineEgg = { at: string | null; size: number | null; places: string[]; tone: EggLook["tone"]; files: ({ fid: string; name: string; size: number | null; own: string; store: string } & Look)[]; own?: string; nth?: number }; // own: when they all lie in the one store
// One store that a card uses. Without count and size: a cloud that is not known now. locked: how many of its files are, see file-marks.ts. pre: how many of count are from before a restore, see pre.ts.
type StoreLine = { id: string; name: string; kind: string; permanent: boolean; count?: number; size?: number; locked?: number; pre?: number; eggs: LineEgg[]; archive?: KeptThere };
// rows: how many the phone wants on a page, see rowsIn().
// side: only the files or the stores of one side. lines: each card, or the one that is asked for, with the newest eggs of both sides, or of each store that it uses.
type Filter = { page: number; by?: unknown; card?: unknown; store?: unknown; rows?: unknown; side?: unknown; lines?: unknown };
export function sideIn(side: unknown): Side | undefined {
  if (side !== undefined && side !== "backup" && side !== "permanent") throw Error();
  return side;
}
const NEWEST = 5; // eggs in a line of a card
const MOST = 100; // eggs in one answer

// The same number for each line, as many as an answer may have. rows: how many cards the phone asked for, more of them can have more.
export function fewer<T extends object>(cards: T[], rows?: number): T[] {
  const most = Math.max(MOST, 20 * (rows ?? 0));
  const lines = cards.flatMap(card => "stores" in card && Array.isArray(card.stores) ? card.stores as StoreLine[] : []);
  let each = NEWEST;
  while (each && lines.reduce((n, l) => n + Math.min(each, l.eggs.length), 0) > most) each--;
  if (each < NEWEST) for (const line of lines) line.eggs = line.eggs.slice(0, each);
  return cards;
}
export function rowsIn(rows: unknown) {
  if (rows === undefined) return 10;
  if (typeof rows !== "number" || !Number.isSafeInteger(rows) || rows < 10 || rows > 100) throw Error();
  return rows;
}

// The same rows without the files of each and with only the newest egg of a line, for an answer that would be too long.
export function lighter<T extends object>(result: T): T {
  if (!("data" in result) || !Array.isArray(result.data)) return result;
  return { ...result, data: result.data.map((row: object) => ({ ...row, ...("files" in row && { files: undefined }),
    ...("stores" in row && Array.isArray(row.stores) && { stores: (row.stores as StoreLine[]).map(line => ({ ...line, eggs: line.eggs.slice(0, 1) })) }) })) };
}

export function fileTotals(rows: { size: number | null; count?: number }[]) {
  return { count: rows.reduce((n, r) => n + (r.count ?? 1), 0),
    size: rows.reduce((n, r) => n + (r.size ?? 0), 0) };
}

function files(depots: Depot[], pc?: string, collect?: (file: SourceFile) => void, describe?: (file: EggSource) => void, looked: ReturnType<typeof looksIn> = () => ({})) { // looked: what somebody put on a file, see file-marks.ts
  const cards = new Map<string, Group>(), stores = new Map<string, Group>(), all: FileRow[] = [], marks = new Map<FileRow, Record<Side, string[]>>();
  const lies = new Map<FileRow, string>(), more = new Map<FileRow, { from: string; shape: EggLook["tone"][number]; look: Look }>(), waits = new Set<string>(), used = new Map<string, Map<string, StoreLine & { rows: FileRow[]; unknown?: boolean }>>();
  const group = (map: Map<string, Group>, id: string, name: string, kind: string, permanent = false) => {
    if (!map.has(id)) map.set(id, { id, name, kind, permanent, rows: [] });
    return map.get(id)!;
  };
  for (const depot of depots.toSorted((a, b) => Number(!!a.copy) - Number(!!b.copy))) {
    group(stores, depot.id, safe(titled(depots, depot), "저장소"), kindOf(depot.drive), !!depot.copy);
  }
  const accounts = new Map<string, string>(); // whose the cloud of a store is, where that is known
  const names = new Map(depots.map(depot => [depot.id, givenName(depot.name && titled(depots, depot))]));
  // A store that a card uses, also when nothing of it lies there. own: the name it was given in the card.
  function uses(job: string, id: string, title: string, permanent: boolean, kind = "folder", unknown = false, own?: string) {
    if (!used.has(job)) used.set(job, new Map());
    const its = used.get(job)!, known = stores.get(id);
    if (!its.has(id)) its.set(id, { id, name: names.get(id) ?? givenName(own) ?? known?.name ?? safe(title, permanent ? "영구 저장소" : "백업 저장소"), kind: known?.kind ?? kind, permanent, eggs: [], rows: [] });
    const one = its.get(id)!;
    if (unknown) one.unknown = true;
    return one;
  }
  const looks = new Map<string, EggLook & { original: boolean; sides: Record<Side, string[]> }>();
  function add(job: Pick<Job, "id" | "name" | "type" | "method">, k: Pick<Kept, "name" | "bytes" | "parts" | "other">, at: string | undefined,
    id: string, title: string, permanent: boolean, kind = "folder", entry?: LogEntry, place?: Place, source?: { from: string; binding: unknown; virtual?: boolean; dir?: string; made?: LogEntry; account?: string; bucket?: string; folder?: boolean }) { // folder: how big it is can be found out later, so that does not tell it from others
    if (k.name === GONE) return;
    const card = group(cards, job.id, safe(job.name, "Backup"), job.type);
    const store = group(stores, id, safe(title, permanent ? "영구 저장소" : "백업 저장소"), kind, permanent);
    // Keep one row per file, sharing the marks of the same backup across its destinations.
    const key = JSON.stringify(k.other ? [job.id, source?.from, k.name] : [job.id, at ?? k.name]); // another file with that name is no copy of it
    let look = looks.get(key);
    if (!look) {
      look = { places: [], tone: [], original: false, sides: { backup: [], permanent: [] } };
      looks.set(key, look);
    }
    const { places, tone } = look;
    if (!permanent && !look.original) {
      tone.length = 0;
      look.original = true;
    }
    places.push(kind);
    look.sides[permanent ? "permanent" : "backup"].push(kind);
    const { shape } = formAt(job, entry ?? { message: k.name }, place ?? { id: "" }, { parts: k.parts, copy: permanent && !k.parts });
    if ((!permanent || !look.original) && !tone.includes(shape)) tone.push(shape);
    const from = source?.from ?? place?.id ?? id;
    const put = looked(job.id, from, k.name);
    const fid = fileTag([pc, job.id, from, k.name, at, source?.folder ? "folder" : k.bytes, source?.binding]);
    if (source && (collect || describe)) {
      const file = { fid, id: job.id, from, name: k.name, at, bytes: k.bytes, virtual: !!source.virtual, depot: id, ...(k.other && { other: k.other }) };
      collect?.(file);
      if (describe) {
        const form = formAt(job, entry ?? { message: k.name }, place ?? { id: "" }, { parts: k.parts, copy: permanent && !k.parts });
        describe({ ...file, ...put, dir: source.dir ?? place?.drive?.folder ?? place?.dest, permanent, kind, title: store.name,
          form, durationMs: (entry ?? source.made)?.durationMs, sync: job.method === "sync" && !permanent, account: source.account, bucket: source.bucket ?? bucketOf(place?.drive) });
      }
    }
    const row = { fid, cardId: job.id, places, tone, name: nameOf(k.name), at: at ?? null, size: k.bytes, place: store.name, card: card.name, permanent, own: kind, store: id, ...put };
    more.set(row, { from, shape, look: put });
    card.rows.push(row);
    store.rows.push(row);
    all.push(row);
    marks.set(row, look.sides);
    lies.set(row, id);
    if (source?.account) accounts.set(id, source.account);
    uses(job.id, id, title, permanent, kind).rows.push(row);
  }
  const sideOf = (r: FileRow): Side => r.permanent ? "permanent" : "backup";
  const newest = (rows: FileRow[]) => rows.toSorted((a, b) => (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0));
  // The number of each backup in its card: 1 is the newest.
  function number() {
    for (const { rows } of cards.values()) {
      const nths = new Map<string, number>();
      for (const row of newest(rows)) {
        const key = row.at ?? row.name;
        if (!nths.has(key)) nths.set(key, nths.size + 1);
        row.nth = nths.get(key);
      }
    }
  }
  // Every file of each card by itself, the newest first: of one backup first those in the backup stores, then those in the permanent ones.
  function lists(): Map<string, CardFiles> {
    number();
    return new Map([...new Set([...used.keys(), ...cards.keys()])].map(id => [id, {
      files: newest(cards.get(id)?.rows ?? []).map(row => ({ fid: row.fid, name: row.name, ...(row.at !== null && { at: row.at }), ...(row.size !== null && { size: row.size }), kind: row.own,
        tone: [more.get(row)!.shape], ...(row.permanent && { permanent: true as const }), nth: row.nth!, from: more.get(row)!.from, store: row.store, ...more.get(row)!.look })),
      stores: [...used.get(id)?.values() ?? []].map(({ id, name, kind, permanent }) => ({ id, name, kind, permanent })), ...(waits.has(id) && { waits: true as const }),
    }]));
  }
  const sums = (rows: FileRow[]): Sides => ({ backup: fileTotals(rows.filter(r => !r.permanent)), permanent: fileTotals(rows.filter(r => r.permanent)) });
  // One egg for one backup, with its files on that side only.
  function line(rows: FileRow[], side: Side) {
    const mine = rows.filter(r => sideOf(r) === side);
    return { ...fileTotals(mine), eggs: eggsOf(mine, r => marks.get(r)![side]) };
  }
  function eggsOf(mine: FileRow[], places: (row: FileRow) => string[]) {
    const eggs = new Map<string, LineEgg>();
    for (const { fid, name, at, size, tone, own, store, nth, note, lock } of newest(mine)) {
      const key = at ?? name;
      if (!eggs.has(key) && eggs.size === NEWEST) break;
      if (!eggs.has(key)) eggs.set(key, { at, size, places: [], tone, files: [], own, nth });
      const egg = eggs.get(key)!;
      egg.files.push({ fid, name, size, own, store, ...(note && { note }), ...(lock && { lock }) });
      if (egg.files[0].store !== store) egg.own = undefined;
    }
    for (const r of mine) {
      const egg = eggs.get(r.at ?? r.name);
      if (egg) egg.places = places(r);
    }
    return [...eggs.values()];
  }
  const storesIn = (card: string): StoreLine[] => [...used.get(card)?.values() ?? []].sort((a, b) => Number(a.permanent) - Number(b.permanent))
    .map(({ rows, unknown, ...info }) => { const locked = rows.filter(r => r.lock).length, pre = rows.filter(r => isPre(r.name)).length; return { ...info, ...(!unknown && fileTotals(rows)), ...(locked && { locked }), ...(pre && { pre }), eggs: eggsOf(rows, () => [info.kind]) }; });
  function result({ page, by = "card", card, store, rows: size, side: wanted, lines }: Filter) {
    const side = sideIn(wanted);
    number();
    if (by !== "card" && by !== "store" && by !== "file" ||
        card !== undefined && (by !== "card" || typeof card !== "string") ||
        store !== undefined && (by !== "store" && card === undefined || typeof store !== "string") ||
        lines !== undefined && (lines !== true && lines !== "stores" || by !== "card" || card !== undefined && (lines !== "stores" || store !== undefined || size !== undefined) || side)) throw Error();
    const groups = by === "store" ? stores : cards;
    const id = card ?? store, one = lines ? card : undefined;
    if (one !== undefined && !used.has(String(one))) throw Error();
    if (by === "file" || id !== undefined && !lines) {
      let rows = by === "file" ? all : groups.get(String(id))?.rows;
      if (!rows) throw Error();
      if (card !== undefined && store !== undefined) {
        const line = used.get(String(card))?.get(String(store));
        if (!line) throw Error();
        rows = rows.filter(r => lies.get(r) === store).map(r => ({ ...r, places: [line.kind] }));
      }
      const one = part(newest(side ? rows.filter(r => sideOf(r) === side) : rows), page, rowsIn(size));
      const account = card !== undefined && store !== undefined ? accounts.get(String(store)) : undefined;
      return { ...one, ...fileTotals(rows), ...(account && { account }), ...(side && { sides: sums(rows), data: one.data.map(r => ({ ...r, places: marks.get(r)![side] })) }) };
    }
    const kinds = [...groups.values()].filter(g => one === undefined || g.id === one), sideGroups = side && by === "store" ? kinds.filter(g => g.permanent === (side === "permanent")) : kinds;
    const selected = part(sideGroups, page, rowsIn(size)), sides = side || lines ? sums(all) : undefined;
    if (sides && by === "store") for (const one of ["backup", "permanent"] as const) sides[one].stores = kinds.filter(g => g.permanent === (one === "permanent")).length;
    return { ...selected, ...fileTotals(all), ...(sides && { sides }), data: fewer(selected.data.map(({ rows, id, name, kind }) => ({
      id, name, kind, ...fileTotals(rows), ...(lines === true && { lines: { backup: line(rows, "backup"), permanent: line(rows, "permanent") } }), ...(lines === "stores" && { stores: storesIn(id) }), last: rows.reduce<string | null>((at, r) => r.at && (!at || r.at > at) ? r.at : at, null),
    })), size === undefined ? undefined : rowsIn(size)) };
  }
  return { add, uses, result, lists, waits };
}

// The id under which the phone knows this PC.
const selfId = (d: Data) => d.relay?.pc || d.bosses?.[0]?.id;
const depotsIn = ({ world, pc: id }: VirtualPart) => { const pc = world.pcs.find(p => p.id === id); return pc ? world.run(() => depotsOf(pc)) : []; };
const shown = (depots: DepotView[]) => depots.map(d => ({ ...d, name: d.title, copy: d.copy || undefined }));
type Sink = ReturnType<typeof files>;
// What the virtual cards of a PC have, and what lies in its stores.
function addVirtual(part: VirtualPart, depots: DepotView[], { add, uses }: Sink, alone: unknown, lined: boolean, describe: boolean) {
  const pc = part.world.pcs.find(p => p.id === part.pc);
  part.world.run(() => {
    const virtual = (from: string, drive?: Place["drive"]) => ({ from, binding: generation(part.world.stores), virtual: true, ...(drive && pc && { account: mailOn(pc.id) }) });
    for (const job of part.jobs) {
      if (job.draft || alone && job.id !== alone) continue;
      const first = placesOf(job)[0];
      if (!job.placeOff) uses(job.id, job.depot?.id ?? job.id + ":first", job.depot?.name || titleOf(job, job.placeId ?? "first"), false, kindOf(job.drive));
      if (!job.placeOff && !isLost(job)) for (const e of keptOf(job)) {
        const name = fileOf(e.message);
        if (name) add(job, { name, bytes: e.size ?? null }, e.at, job.depot?.id ?? job.id + ":first",
          job.depot?.name || titleOf(job, job.placeId ?? "first"), false, kindOf(job.drive), e, first, virtual(first.id, job.drive));
      }
      for (const { store, files, place } of copiesOf(job)) {
        uses(job.id, store.depot?.id ?? job.id + ":store:" + store.id, store.title, true);
        for (const e of files) {
          const name = fileOf(e.message);
          if (name) add(job, { name, bytes: e.size ?? null }, e.at, store.depot?.id ?? job.id + ":store:" + store.id, store.title, true, "folder", undefined, undefined,
            { ...virtual(place), made: e, dir: describe ? path.win32.join(store.dest, store.depot?.sub ?? subOf(job)) : undefined });
        }
      }
    }
    if (part.world.stores.guests.size) {
      const sources = ["", ...virtualPcs(part.world).map(p => p.id)];
      const cards = new Map(sources.flatMap(id => virtualPart(part.world, id).jobs.map(j => [j.id, j] as const)));
      const visits = describe ? visitors().files : [];
      for (const guest of part.world.stores.guests) {
        if (guest.pc !== part.pc || lined && alone && guest.id !== alone) continue;
        const job = cards.get(guest.id), depot = depots.find(d => d.id === guest.depot);
        if (job && depot && !depot.lacks) add(job, guest, guest.at, depot.id, depot.title, true, kindOf(depot.drive), undefined, undefined,
          { ...virtual(guest.place, depot.drive), bucket: bucketOf(depot.drive), dir: visits.find(v => v.place === guest.place)?.guest?.dir });
      }
    }
  });
}
// The files of one virtual card, put together again only when something of it is another.
const drawn = new WeakMap<object, Map<string, { mark: string; its?: CardFiles }>>();
export function virtualList(d: Data, part: VirtualPart, job: JobView): CardFiles | undefined {
  const { stores } = part.world, all = drawn.get(stores) ?? new Map<string, { mark: string; its?: CardFiles }>();
  drawn.set(stores, all);
  const mark = part.world.run(() => JSON.stringify([selfId(d), markOf(job), job.name, job.method, job.placeOff, job.depot, job.stores, isLost(job)])), known = all.get(job.id);
  if (known?.mark === mark) return known.its;
  const depots = depotsIn(part), sink = files(shown(depots), part.pc || selfId(d));
  addVirtual({ ...part, jobs: [job] }, depots, sink, job.id, true, false);
  const its = sink.lists().get(job.id);
  all.set(job.id, { mark, its });
  return its;
}

// Only the dashboard's known cloud contents. A phone read never refreshes a cloud. count: only how many there are, no folder is measured. lost: a place cannot be opened, and is left out then.
export async function inventory(d: Data, filter: Filter, part?: VirtualPart, collect?: (file: SourceFile) => void, describe?: (file: EggSource) => void, count?: "all" | "virtual", lost?: () => void, told?: (lists: Map<string, CardFiles>) => void) {
  const alone = describe || filter.lines ? filter.card : undefined; // nothing of another card is looked at
  const onlyVirtual = count === "virtual" || part?.pc || virtualId(filter.card) || virtualId(filter.store);
  const depots = part ? depotsIn(part) : [];
  const sink = files(onlyVirtual ? shown(depots) : allStores(d), part?.pc || selfId(d), collect, describe, looksIn(d));
  const { add, uses, result, waits } = sink, done = () => {
    told?.(sink.lists());
    const answer = result(filter);
    if (filter.lines !== "stores") return answer;
    for (const one of answer.data) {
      const job = "stores" in one && one.stores && d.jobs.find((j) => j.id === one.id);
      if (job) one.stores = withArchive(d, job, one.stores!, (line) => ({ ...line, permanent: true, count: 0, size: 0, eggs: [] }));
    }
    return answer;
  };
  if (part) addVirtual(part, depots, sink, alone, !!filter.lines, !!describe);
  if (onlyVirtual) return done();
  const without = (e: unknown): never[] => { if (!lost) throw e; lost(); return []; };
  let acts: Act[] | undefined;
  for (const job of d.jobs) {
    if (job.draft || alone && job.id !== alone) continue;
    const log = await readHistory(job.id), places = placesOf(job);
    for (const place of places) {
      const { id, depot, drive } = place;
      const cached = drive && seen.get(job.id + " " + id)?.value;
      if (isListed(place)) uses(job.id, depot?.id ?? job.id + ":" + id, titleOf(job, id), false, kindOf(drive), !!drive && (!cached || !!cached.problem), job.called?.[id]);
      if (drive && !cached) waits.add(job.id);
      if (cached?.problem) continue;
      const kept = drive ? cached?.kept
        : await onDisk(only(job, place), id, places.length === 1, log, undefined, false, !!count).catch(without);
      // The shelf counts the mirror and its deleted items as one folder.
      const gone = kept?.find(k => k.sync && k.name === GONE);
      for (const k of kept ?? []) {
        const entry = k.sync ? log.find(e => e.ok) : madeBy(log, id, k.name);
        const file = k.sync && gone ? { name: k.name, bytes: k.bytes === null || gone.bytes === null ? null : k.bytes + gone.bytes } : k;
        add(job, file, entry?.at, depot?.id ?? job.id + ":" + id, titleOf(job, id), false, kindOf(drive), entry, place, { from: id, binding: [place, k.dir, k.key], dir: k.dir, folder: k.folder, account: drive && accountMail(drive) });
      }
    }
    if (!job.stores?.length) continue;
    const past = pastOf(job, acts ??= await readActs());
    for (const store of storesOf(job.stores)) {
      uses(job.id, store.depot?.id ?? job.id + ":store:" + store.id, store.title, true, "folder", false, store.name && store.title);
      const mine = await inStore(job, store.dest, ownSubs(job, store, past.names), log, past.ends, undefined, false, !!count).catch(without);
      for (const { dir, kept } of mine) for (const k of kept) {
        const entry = copiedFrom(log, k.name);
        add(job, k, entry?.at, store.depot?.id ?? job.id + ":store:" + store.id, store.title, true, "folder", undefined, undefined,
          { from: `${STORE_PLACE}${store.id} ${path.relative(store.dest, dir).split(path.sep).join("/")}`, binding: [store.dest, k.stamp], dir, made: entry, folder: k.folder });
      }
    }
  }
  for (const { one, title, depot } of await guestsNow(undefined, true)) {
    if (filter.lines && alone && one.job.id !== alone) continue;
    add(one.job, one, one.made ?? one.came, depot.id, title, true, kindOf(depot.drive), undefined, undefined, { from: GUEST + one.id, binding: [one, depot], dir: describe ? guestAt(depot, one) : undefined, account: depot.drive && accountMail(depot.drive), bucket: bucketOf(depot.drive) });
  }
  return done();
}

// Older peers already have a paged disk inventory. Never forward the paths in it.
export async function olderFiles(jobs: Job[], depots: DepotView[], filter: Filter,
  load: (id: string, after?: string) => Promise<import("./disk-pages").FilesPage>) {
  const { add, uses, result } = files(depots.map(d => ({ ...d, name: d.title, copy: d.copy || undefined })));
  for (const job of jobs) {
    if (job.draft || filter.lines && filter.card !== undefined && job.id !== filter.card) continue;
    for (const place of placesOf(job)) if (isListed(place)) uses(job.id, place.depot?.id ?? job.id + ":" + place.id, titleOf(job, place.id), false, kindOf(place.drive), false, job.called?.[place.id]);
    for (const store of storesOf(job.stores ?? [])) uses(job.id, store.depot?.id ?? job.id + ":store:" + store.id, store.title, true, "folder", false, store.name && store.title);
    let after: string | undefined;
    do {
      const reply = await load(job.id, after);
      for (const file of reply.items) {
        if (file.job !== job.id) continue;
        const permanent = !!file.guest || file.place.startsWith("store ");
        const title = file.guest?.title || (permanent ? "영구 저장소" : titleOf(job, file.place));
        const key = permanent ? file.place.split(" ")[1] : file.place;
        add(job, file, file.at, file.depot ?? job.id + (permanent ? ":store:" : ":") + key, title, permanent);
      }
      if (reply.next && reply.next === after) throw Error();
      after = reply.next;
    } while (after);
  }
  return result(filter);
}

function localDay(date: Date) {
  return `${date.getFullYear().toString().padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// One bar of the charts, as on the page. What is 0 or not known is left out. ms: of the `timed` ones together; stored: what lay in the permanent stores at its end, with n: 0 where it is known that nothing did.
export type PhoneBar = { from: string; ok: number; failed: number; size?: number; ms?: number; timed?: number; out?: number; outSize?: number; stored?: Stored };
// From when on both are written down: none where they always were. Without all of this, the PC cannot tell it.
type Beside = { stored: (Stored | null)[]; storedSince?: number; outSince?: number };
const withSums = (bar: PhoneBar, sum: Partial<RunSum>): PhoneBar => {
  const { ok = 0, n = 0, size, ms, timed, out, outSize } = sum;
  return { ...bar, ok, failed: n - ok, ...(size && { size }), ...(ms && timed && { ms, timed }), ...(out && { out }), ...(outSize && { outSize }) };
};
// Whoever holds these PCs together counts those that cannot tell it, as the page does.
type Charts = { charts: true; outSince?: string; storedSince?: string; outWithout?: number; storedWithout?: number };

export async function phoneStats(jobs: Job[], page: number, span: unknown = "week", history: (id: string, from: number, to: number) => Promise<LogEntry[] | { entries: LogEntry[]; more: boolean }> = readHistory, language = osLanguage(), running = false, away: unknown = 0, beside?: (edges: number[]) => Promise<Beside>, rows?: unknown) {
  if (span !== "week" && span !== "month" && span !== "year") throw Error();
  const now = new Date(), y = now.getFullYear(), m = now.getMonth(), day = now.getDate();
  const locale = new Intl.Locale(language).maximize() as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
  const first = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 7;
  const week = day - ((now.getDay() - first + 7) % 7);
  const boundary = (offset: number) => running ? new Date(runningStart(span, +now, offset)) : span === "year" ? new Date(y + offset, 0, 1)
    : span === "month" ? new Date(y, m + offset, 1) : new Date(y, m, week + 7 * offset);
  const back = running ? away : 0;
  if (typeof back !== "number" || !Number.isSafeInteger(back) || back < 0) throw Error();
  const start = boundary(-back), end = boundary(1 - back), previous = boundary(-1 - back);
  if (!(previous < start && start < end) || start.getFullYear() < 1) throw Error();
  let more = false;
  const sum = () => ({ ok: 0, failed: 0 });
  const sums: RunSum[] = [], starts: number[] = [];
  for (const date = new Date(start); date < end;) {
    starts.push(+date);
    sums.push(noSum());
    if (span === "year") date.setMonth(date.getMonth() + 1);
    else date.setDate(date.getDate() + 1);
  }
  const total = sum(), before = sum(), cards = [];
  const failures = new Map<string, { count: number; text: string }>();
  let size = 0;
  for (const job of jobs) {
    const card = { id: job.id, name: safe(job.name, "Backup"), kind: job.type, ...sum() };
    cards.push(card);
    const log = await history(job.id, +previous, +end);
    if (!Array.isArray(log)) more ||= log.more;
    const entries = Array.isArray(log) ? log : log.entries;
    for (const { at, out } of entries) {
      const time = Date.parse(at);
      if (out && time >= +start && time < +end) addOut(sums[starts.findLastIndex(from => from <= time)], out);
    }
    for (const run of runsOf(job, entries)) {
      if (run.at >= +end || !Number.isFinite(run.at)) continue;
      if (run.at < +start) more = true;
      if (run.at < +previous) continue;
      const key = run.ok ? "ok" : "failed";
      if (run.at < +start) { before[key]++; continue; }
      addRun(sums[starts.findLastIndex(from => from <= run.at)], run);
      total[key]++;
      card[key]++;
      size += run.size;
      if (run.ok) continue;
      const reason = run.step + "\n" + run.message;
      const found = failures.get(reason);
      if (found) found.count++;
      else failures.set(reason, { count: 1, text: safe((run.step ? run.step + "에서 멈춤 " : "") + run.message, "백업 실패") });
    }
  }
  const result = part(cards.sort((a, b) => b.failed - a.failed), page, rowsIn(rows));
  const reasons = [...failures.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  const told = await beside?.([...starts, +end]).catch((e) => { console.error("stored files not told", e); return undefined; });
  const bars = sums.map((one, i) => { const stored = told?.stored[i]; return { ...withSums({ from: new Date(starts[i]).toISOString(), ok: 0, failed: 0 }, one), ...(stored && { stored }) }; });
  const charts: Charts = { charts: true, ...(told ? { ...(told.outSince && { outSince: localDay(new Date(told.outSince)) }), ...(told.storedSince && { storedSince: localDay(new Date(told.storedSince)) }) } : { outWithout: 1, storedWithout: 1 }) };
  const range = running && { from: localDay(start), to: localDay(back ? new Date(+end - 1) : now), more };
  return { ...result, data: { ...range, ...charts, ...total, before, size, bars, cards: result.data, reasons, reasonsTotal: failures.size } };
}

async function recentBackups(d: Data, page: number, virtual: VirtualPart | undefined, size: number) {
  const running = [], finished = [];
  let omitted = 0;
  for (const job of virtual?.jobs ?? []) {
    if (job.status === "running" && !job.trying && job.progress) {
      running.push({ job, at: new Date(job.progress.began).toISOString(), run: undefined });
    }
    const log = virtual!.world.run(() => logOf(job.id));
    if (!log) continue;
    const limit = Math.min(log.length, page * size + log.added.filter(e => e.cancelled).length);
    omitted += log.length - limit;
    let next = Infinity;
    for (const entry of log.slice(0, limit)) {
      if (!entry.cancelled) finished.push({ job, at: entry.at, entry, next });
      next = Date.parse(entry.at);
    }
  }
  for (const job of virtual?.pc ? [] : d.jobs) {
    const state = d.state[job.id], run = shared.runs.get(job.id);
    if (state?.status === "running" && state.phase !== QUEUED && !run?.trial) {
      const start = run?.progress.began ?? Date.parse(state.startedAt);
      running.push({ job, at: new Date(start).toISOString(), run });
    }
    let next = Infinity;
    for (const entry of await readHistory(job.id)) {
      if (!entry.cancelled) finished.push({ job, at: entry.at, entry, next });
      next = Date.parse(entry.at);
    }
  }
  const newest = (a: { at: string }, b: { at: string }) => Date.parse(b.at) - Date.parse(a.at);
  const selected = part([...running.sort(newest), ...finished.sort(newest)], page, size);
  const rows: RecentRow[] = selected.data.flatMap(r => "entry" in r && r.entry.ok ? [{ job: r.job.id, entry: r.entry, at: r.at }] : []);
  if (virtual) virtual.world.run(() => virtualEggs(rows.filter(r => virtualId(r.job))));
  await recentEggs(rows.filter(r => !virtualId(r.job))).catch(() => { /* The history stays readable without the disks. */ });
  // Phone requests record the caller on the start action, not necessarily on completion.
  const acts = !virtual?.pc && selected.data.length ? await readActs() : [];
  const who = (by?: string) => by ? safe(by, "…") : "auto";
  const data = selected.data.map(row => {
    const { job, at } = row;
    const fields = { card: job.id, name: safe(job.name, "Backup"), kind: job.type, at };
    const previous = acts.find(a => a.job === job.id && a.at <= at &&
      (a.text === "지금 백업 누름" || a.tone === "ok" || a.tone === "failed" || a.tone === "off"));
    const caller = previous?.text === "지금 백업 누름" ? previous.by : undefined;
    if ("run" in row) return { ...fields, state: "running", ok: false, took: Math.max(0, Date.now() - Date.parse(at)),
      size: null, by: who(row.run?.auto ? undefined : row.run?.by || caller) };
    const { entry, next } = row;
    const { ok, message, durationMs: took, size } = entry;
    const error = ok ? undefined : (entry.step ? stepText(entry) + "에서 멈춤 " : "") + message;
    const text = ok ? message : "백업 실패 " + error;
    const end = Date.parse(at) + took;
    const act = acts.find(a => a.job === job.id && a.tone === (ok ? "ok" : "failed") &&
      a.text === text && Date.parse(a.at) >= end && Date.parse(a.at) < next);
    const files = rows.find(r => r.entry === entry && r.job === job.id)?.eggs;
    const { spots, shapes } = recentLook(files ?? []), places = spots.map(s => kindOf(s.drive)), permanent = spots.some(s => s.copy);
    const eggs = files?.map(e => ({ at, size: e.size ?? undefined, places, tone: shapes, ...(permanent && { permanent }) }));
    const list = virtualId(job.id) ? virtualList(d, virtual!, virtual!.jobs.find(j => j.id === job.id)!) : listOf(job.id);
    const own = list?.files.filter(f => f.at === at).slice(0, MOST_FILES).map(fileEgg);
    return { ...fields, ok, took, size: size ?? null, by: who(act?.by || caller), eggs, ...(ok && own && (own.length || !files?.length) && { files: own }),
      ...(error !== undefined && { error: safe(error, "백업 실패") }) };
  });
  const total = selected.total + omitted;
  return { ...selected, data, total, pages: Math.max(1, Math.ceil(total / size)) };
}

// What was done in the virtual part, beside what was really done.
export function virtualActs(virtual: VirtualPart) {
  const ids = new Set(virtual.jobs.map(j => j.id));
  const rows = [...virtual.world.run(() => recordsOn(virtual.pc)), ...virtual.world.moved.filter(m => m.pc === virtual.pc)];
  return rows.map(row => row.act).filter(act => !act.job || ids.has(act.job));
}

// With `rows` the answer says how many it had on a page. A version that does not know that says nothing.
export async function phoneRead(d: Data, request: Record<string, unknown>, virtual?: VirtualPart) {
  const answer = await readPage(d, request, virtual);
  return { ...answer, ...(request.rows !== undefined && { rows: rowsIn(request.rows) }) };
}
async function readPage(d: Data, { what, page, card, span, running, away, by, store, rows, side, lines }: Record<string, unknown>, virtual?: VirtualPart) {
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1) throw Error();
  if (what === "files") return inventory(d, { page, card, by, store, rows, side, lines }, virtual);
  if (card !== undefined || by !== undefined || store !== undefined) throw Error();
  if (what === "recent") return recentBackups(d, page, virtual, rowsIn(rows));
  if (what === "stats") {
    const own = async (edges: number[]) => ({ ...await storedNow(edges), outSince: d.outSince ? Date.parse(d.outSince) : Date.now() });
    // Of what is virtual all is known since ever.
    const all = async (edges: number[]): Promise<Beside> => {
      const made = noCopies(edges), its = virtual!.pc ? undefined : await own(edges);
      virtual!.world.run(() => { for (const { id } of virtual!.jobs) addCopies(made, copiedOf(id), edges); });
      if (!its) return { stored: made };
      return { ...its, stored: its.stored.map((one, i) => joinStored(one, virtual!.jobs.length ? made[i] : null)) };
    };
    if (!virtual) return phoneStats(d.jobs, page, span, readHistory, d.notify?.language, running === true, away, own, rows);
    const jobs = virtual.pc ? virtual.jobs : [...d.jobs, ...virtual.jobs];
    return phoneStats(jobs, page, span, async (id, from, to) => {
      if (!virtualId(id)) return readHistory(id);
      return virtual.world.run(() => {
        const log = logOf(id);
        if (!log) return [];
        const entries = log.between(from, to);
        // Check for older runs without materializing the entire virtual history.
        for (let i = log.length - 1; running === true && i >= 0; i--) {
          const last = log.brief(i);
          if (last.at >= from) break;
          if (!last.off) return { entries, more: true };
        }
        return entries;
      });
    }, d.notify?.language, running === true, away, all, rows);
  }
  if (what !== "activity") throw Error();
  const acts = virtual?.pc ? [] : await readActs();
  if (virtual) {
    const extra = virtualActs(virtual);
    if (extra.length) return activity([...acts, ...extra].sort((a, b) => b.at.localeCompare(a.at)), page, rowsIn(rows));
  }
  return activity(acts, page, rowsIn(rows));
}

function activity(acts: Act[], page: number, size: number) {
  const result = part(acts, page, size);
  return { ...result, data: result.data.map(({ name, text, by, at, tone }) => ({
    name: safe(name, "Backup"), text: safe(restoreText(text), "…"), who: safe(by ?? "", "…") || "자동", at, tone,
  })) };
}
