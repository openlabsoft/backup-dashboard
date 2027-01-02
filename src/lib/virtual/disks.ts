import { createHash } from "node:crypto";
import type { DisksView, KeptView, SpotView } from "../disk-view";
import { type DisksPage, disksPage, type FilesPage, filesPage, usesPage } from "../disk-pages";
import type { Row, TaskSums, TaskView } from "../disks";
import { allOf, allPrefix, byDays, dayPrefix, daysOf, goes, type Rule, whereOf } from "../keep";
import { eggsAt, shelfOf } from "../file-eggs";
import type { RecentRow } from "../recent-eggs";
import { numbersOf, PAGE, pageById } from "../pages";
import type { Lodger } from "../lodgers";
import { lyingOf } from "../lying";
import { BUSY, cleanBegin, cleanPreview, Cleans, cleanStop, isCleaning } from "./clean";
import { deletion, placeTitle } from "../operations";
import { FIRST_PLACE, STORE_PLACE } from "../places";
import type { Card, Listed } from "../retention";
import { type Preview, previewSums } from "../retention-sums";
import { shelfPage } from "../shelf-pages";
import type { Made, Shelf } from "../shelves";
import { cloudName, fileOf, needsTemp } from "../steps";
import type { JobView, LogEntry, StoreView } from "../types";
import { mailOn, OURS } from "../virtual-id";
import { long } from "./crowd";
import { copiesOf, copiesOn, COPIES, depotsOf, isKept, removeCopy, removeKept, removeVisitor, visitors } from "./stores";
import { cardsOn, diskOf, type Drawn, faultOf, freeOf, isBusy, isLost, keptOf, keptSize, logOf, MAKES, pcOf, type Pc, roomsOn, SHARE, subOf, sumOf, stir, w } from "./world";

// The virtual disks and backup files: looked at and deleted as on the page for the real ones, see disks.ts. A file here is a line in the log of a card. There is no other one.
const TURN = [60, 350]; // ms for a file: at least, at most
const WHOLE = 4000; // ms for all of them, when there are many

type Going = { at?: string; task: TaskView; timer?: NodeJS.Timeout };
type Look = { key: string; view: DisksView; made: Map<KeptView, Made> };
type Listing = { pc: string; spot?: string; rev: number; files: KeptView[]; bytes: number }; // all files of a PC, the newest first
export class Tasks {
  readonly by = new Map<string, Going>(); // by the PC
  readonly plans = new Map<string, { pc: string; plan: Preview }>();
  readonly looks = new Map<string, Look>();
  readonly sights = new Map<string, { rev: number; pc?: Pc; view: DisksView }>();
  readonly pages = new Map<string, { rev: number; pc?: Pc; page: DisksPage }>();
  listing?: Listing;
  readonly cleans = new Cleans();
  end() { for (const { timer } of this.by.values()) clearInterval(timer); this.by.clear(); this.cleans.end(); }
}

// Which backup one is of, as shelves.ts tells it of the real ones.
export function madeOf(job: JobView, e: LogEntry, original: boolean): Made {
  const own = original ? e : logOf(job.id)?.file(fileOf(e.message)!);
  if (!own) return { key: `guest ${fileOf(e.message)}` };
  return own.gone ? { key: `removed ${own.at} ${fileOf(own.message)}` } : { key: `made ${own.at} ${own.message}`, entry: own };
}
const SIGHTS = 30; // PCs that are kept ready
const HELD = 200_000; // files that are kept ready, of all PCs together
// The disks of a PC and what each card has there, without every single file: there can be a hundred thousand.
function sight(pc: string): DisksView {
  const its = pcOf(pc), rev = w.revs.get(pc) ?? 0, { sights } = w.tasks, known = sights.get(pc);
  if (known?.rev === rev && known.pc === its) return known.view;
  const all = cardsOn(pc).filter((j) => !j.wrong), view = its ? viewOf(its, all) : aloneOf(all);
  sights.delete(pc);
  if (sights.size >= SIGHTS) sights.delete(sights.keys().next().value!);
  sights.set(pc, { rev, pc: its, view });
  return view;
}
// How many files can be listed of a card at a place.
const manyIn = (view: DisksView) => { const by = new Map(view.cards.flatMap((card) => card.places.map((p) => [`${card.id} ${p.id}`, p.problem ? 0 : p.count] as const))); return (_: string, job: string, place: string) => by.get(`${job} ${place}`) ?? 0; };
// The files of all cards of a PC, or of those of its cards that are kept. It stays for as long as nothing of it is different.
function look(pc: string, own = false): Look {
  const its = pcOf(pc), all = (own ? [...w.jobs.owned(pc).keys()].map((id) => w.jobs.get(id)!) : cardsOn(pc)).filter((j) => !j.wrong);
  const key = JSON.stringify([its?.disks.map((d) => [d.total, d.rest]), all.map((j) => [j.id, j.name, j.dest, logOf(j.id)?.rev, j.count, j.keep, j.copies, j.drilled?.at, j.fault, j.drive?.connection, isBusy(j)])]);
  const at = own ? `own ${pc}` : pc, known = w.tasks.looks.get(at);
  if (known?.key === key) return known;
  const made = new Map<KeptView, Made>(), tell = (file: KeptView, its: Made) => { made.set(file, its); return file; };
  const found = { key, made, view: { ...(own ? viewOf(its!, all) : sight(pc)), kept: keptIn(its, all, tell) } };
  const { looks } = w.tasks;
  looks.delete(at);
  let held = found.made.size;
  for (const { made } of looks.values()) held += made.size;
  for (const [id, { made }] of looks) { if (held <= HELD) break; looks.delete(id); held -= made.size; }
  looks.set(at, found);
  return found;
}
// How many files the cards of a PC have in all their places, without making a list of them.
export const filesOn = (pc: string) => sight(pc).cards.reduce((n, { places }) => n + places.reduce((m, p) => m + (p.problem ? 0 : p.count ?? 0), 0), 0);
type Tell = (file: KeptView, its: Made) => KeptView;
const quiet: Tell = (file) => file;
// A backup where it was saved, and a copy of it. last: the newest one of its card.
export function mainFile(j: Drawn, e: LogEntry, last: boolean): KeptView {
  const { result, file } = j.drilled ?? {}, name = fileOf(e.message)!;
  return { depot: j.depot!.id, spot: diskOf(j), job: j.id, place: FIRST_PLACE, name, at: e.at, bytes: e.size ?? 0, state: "ok", last, others: 0, ...(file === name && { drill: result }), ...(faultOf(j).changed?.includes(name) && { state: "other" as const, no: "백업할 때와 내용이 달라 삭제 불가" }) } as KeptView;
}
export const copyFile = (j: JobView, store: StoreView, place: string, e: LogEntry): KeptView => ({ depot: store.depot!.id, spot: COPIES, job: j.id, place, name: fileOf(e.message)!, at: e.at, bytes: e.size ?? 0, state: "ok", last: false, others: 0 });
// The files of some cards of a PC, or of those that are on none. tell: for whoever wants to know which backup each is of.
function keptIn(pc: Pc | undefined, jobs: JobView[], tell?: Tell): KeptView[] {
  const say = tell ?? quiet, of = (job: JobView, e: LogEntry, original: boolean): Made => (tell ? madeOf(job, e, original) : { key: "" });
  if (!pc) return jobs.flatMap((job) => keptOf(job).map((e, i) => say({ job: job.id, place: FIRST_PLACE, spot: diskOf(job), name: fileOf(e.message)!, at: e.at, bytes: e.size ?? 0, state: "ok", last: !i, others: 0 }, of(job, e, true))));
  return [
    ...jobs.flatMap((j) => copiesOf(j).flatMap(({ store, place, files }) => files.map((e) => say(copyFile(j, store, place, e), of(j, e, false))))),
    ...jobs.filter((j) => !isLost(j)).flatMap((j) => keptOf(j).map((e, i) => say(mainFile(j, e, !i), of(j, e, true)))),
  ];
}
// Virtual cards that are on no PC have no disks there. Their files are only in their log.
const aloneOf = (jobs: JobView[]): DisksView => ({ spots: [...new Set(jobs.map(diskOf))].map((id) => ({ id, name: "가상", total: null, free: null, days: null })), cards: [], files: [], others: [] });
export const spotsOn = (pc: Pc): SpotView[] => pc.disks.map((d) => ({ id: d.id, name: d.name, ...(d.cloud && { cloud: d.cloud }), about: "가상", ...(d.id === SHARE ? { total: null, free: null } : { total: d.total, free: freeOf(d, pc.id) }), days: null }));
function viewOf(pc: Pc, own: JobView[]): DisksView {
  const jobs = own.map(roomsOn(pc)), lost = new Set(jobs.filter(isLost).map((j) => j.depot?.id));
  return {
    checkedDepots: depotsOf(pc).flatMap(({ id }) => (lost.has(id) ? [] : id)),
    spots: spotsOn(pc),
    cards: jobs.map((j) => {
      const room = j.rooms?.[FIRST_PLACE], lost = isLost(j);
      return { id: j.id, name: j.name, type: j.type, keep: j.keep, sync: false, trashed: false, places: [{ id: FIRST_PLACE, spot: diskOf(j), at: j.drive ? j.drive.folder : j.dest, bytes: keptSize(j), count: j.count ?? 0, short: room?.short ?? 0, more: room?.more ?? 0, ...(lost && { problem: j.drive ? `${cloudName(j.drive)} 연결 안 됨` : "저장할 위치를 열 수 없음" }) }, ...copiesOf(j).filter(({ files }) => files.length).map(({ store, place, files }) => ({ id: place, spot: COPIES, at: `${store.dest}\\${(store.depot?.sub ?? subOf(j)).replaceAll("/", "\\")}`, bytes: sumOf(files), count: files.length, short: 0 as const, more: 0, store: store.title }))] };
    }),
    files: [],
    others: jobs.filter(needsTemp).map((j) => ({ what: "temp" as const, job: j.id, spot: MAKES, at: j.tempDir!, bytes: 0, short: j.rooms?.temp?.short ?? 0, more: j.rooms?.temp?.more ?? 0 })),
  };
}

export function virtualEggs(rows: RecentRow[]) {
  const active = Map.groupBy(rows.filter(r => r.entry.ok), r => r.job);
  if (!active.size) return;
  for (const [id, items] of active) {
    const eggs = cardEggs(id);
    if (eggs) for (const row of items) row.eggs = eggsAt(eggs, row.at);
  }
}

// All files of a card.
function cardEggs(id: string) {
  const guests = visitors(), job = w.jobs.get(id);
  if (!job || job.wrong) return;
  const pc = pcOf(job.pc), view = pc ? viewOf(pc, [job]) : aloneOf([job]);
  const spots = new Map([...view.spots, ...guests.spots].map(s => [s.id, s]));
  const files = keptIn(pc, [job]).map(file => {
    const place = view.cards[0]?.places.find(p => p.id === file.place);
    const entry = logOf(id)!.file(file.name);
    return { ...file, dir: place?.at, store: place?.store, key: entry?.at ?? file.at ?? file.name, entry };
  });
  const more = guests.files.filter(f => f.job === id).map(file => {
    const entry = logOf(id)!.file(file.name);
    return { file, pc: file.on, spot: spots.get(file.spot)!, key: entry?.at ?? file.name, entry };
  });
  return shelfOf(job, spots, files, more).eggs;
}

// All files with what the logs say of them, as shelf-pages.ts gives those of a real PC.
export function shelves(pc: string, own = false) {
  const { view, made, key } = look(pc, own), cards = new Map(view.cards.map((card) => [card.id, card]));
  const places = new Map(view.cards.flatMap((card) => card.places.map((place) => [`${card.id} ${place.id}`, place] as const)));
  const files = (view.kept ?? []).flatMap((file): Shelf[] => {
    const place = places.get(`${file.job} ${file.place}`);
    if (pc && (!cards.has(file.job) || place?.problem)) return [];
    return [{ ...file, dir: place?.at, ...(place?.store && { store: place.store }), ...made.get(file)! }];
  });
  const guests = pc ? { files: [], spots: [] } : visitors(); // told here of all PCs: a real one knows nothing of them
  const at = new Map<Shelf, number>([...files, ...guests.files].map((file) => [file, Date.parse(file.at ?? "") || 0]));
  return {
    files: [...at.keys()].sort((a, b) => at.get(b)! - at.get(a)!), mark: key,
    problems: view.cards.flatMap((card) => card.places.flatMap(({ problem }) => (problem ? [`${card.name}: ${problem}`] : []))),
    view: { spots: [...view.spots, ...guests.spots], checkedDepots: view.checkedDepots },
  };
}

// Takes one away: from the log of its card, and with it from its virtual disk.
export function removeFile(id: string, name: string) {
  const job = w.jobs.get(id), entry = logOf(id)?.file(name);
  if (!job || !entry || entry.gone || !isKept(job, entry)) throw new Error("없는 백업 파일");
  if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  removeKept(job, name);
}

// What it takes, when it is there and can be deleted now.
function sizeOf({ job: id, name, place }: Row) {
  const job = w.jobs.get(id);
  if (!job) throw new Error("없는 백업");
  if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const entry = place?.startsWith(STORE_PLACE) ? copiesOf(job).find((one) => one.place === place)?.files.find((e) => fileOf(e.message) === name) : logOf(id)?.file(name);
  if (!entry || (!place?.startsWith(STORE_PLACE) && (entry.gone || !isKept(job, entry)))) throw new Error("없는 백업 파일");
  if (!place?.startsWith(STORE_PLACE) && faultOf(job).changed?.includes(name)) throw new Error("백업할 때와 내용이 다름. 삭제 안 함");
  return entry.size ?? 0;
}

const gone = (row: Row) => { row.bytes = sizeOf(row); if (row.place?.startsWith(STORE_PLACE)) removeCopy(w.jobs.get(row.job)!, row.place, row.name); else removeFile(row.job, row.name); row.state = "gone"; };
const busyOn = (pc: string) => w.tasks.by.get(pc)?.task.over === false || isCleaning(pc);
function begin(pc: string, rows: Row[], work: (row: Row) => void) {
  if (!rows.length) throw new Error("삭제할 백업 파일 선택 필요");
  if (busyOn(pc)) throw new Error(BUSY);
  const world = w, task: TaskView = { id: `${OURS}task-${++w.made.tasks}`, over: false, stops: true, rows }, mine: Going = { task };
  const pace = Math.max(TURN[0], Math.min(TURN[1], WHOLE / rows.length)), each = Math.max(1, Math.ceil((rows.length * pace) / WHOLE / 15)); // each: of very many some go at once
  let next = 0;
  mine.timer = setInterval(() => world.run(() => {
    for (let n = 0; n < each && next < rows.length; n++) { const row = rows[next++]; try { work(row); } catch (e) { row.state = "failed"; row.why = (e as Error).message; } }
    if (next < rows.length) return;
    task.over = true;
    clearInterval(mine.timer);
    mine.at = new Date().toISOString();
    stir(pc, true);
  }), pace);
  w.tasks.by.set(pc, mine);
  const { job, name, place } = rows[0];
  w.stores.operations.add({ pc, act: "delete", ...(rows.length === 1 && { name, from: placeTitle(w.jobs.get(job), place ?? FIRST_PLACE) }) }, () => deletion(rows, task.stopped, mine.at));
  stir(pc, true);
  return task;
}

// What goes of each card, as in retention.ts: at the place of the backups, or in each of the copy stores.
function preview(pc: string, rule: Rule, copies: boolean, free: boolean, listed?: Listed[], spot?: string, counts = false): Preview {
  const cards = cardsOn(pc).flatMap((job): (Pick<Card, "id" | "name" | "store" | "reason"> & { files: { name: string; at: string; place?: string; bytes: number }[] })[] => {
    const its = { id: job.id, name: job.name };
    if (!copies && job.placeOff) return [];
    if (spot && !copies && diskOf(job) !== spot) return [];
    if (copies) return copiesOf(job).filter(({ files }) => files.length).map(({ store, place, files }) => ({ ...its, store: store.title, files: files.map((e) => ({ name: fileOf(e.message)!, at: e.at, place, bytes: e.size ?? 0 })) }));
    return [{ ...its, ...(isLost(job) ? { reason: "저장 위치나 백업 파일 확인 불가. 정리 제외", files: [] } : { files: keptOf(job).map((e) => ({ name: fileOf(e.message)!, at: e.at, bytes: e.size ?? 0 })) }) }];
  });
  const shown = listed && new Map(listed.map((one) => [`${one.job} ${one.place}`, new Set(one.names)]));
  const newest = new Map(spot ? [] : cards.map((card) => [card, card.files[0]]));
  if (shown) for (const card of cards) card.files = card.files.filter((f) => shown.get(`${card.id} ${f.place ?? FIRST_PLACE}`)?.has(f.name));
  const where = spot ? "spot" : copies ? "copies" : "main";
  const plan: Preview = { token: counts ? "" : ("all" in rule ? allPrefix(where) : "days" in rule ? dayPrefix(where, rule.days) : where + ":") + `${OURS}plan-${++w.made.tasks}`, where, spot, ...(free && { free }), ...(listed && { listed: true }), cards: cards.filter(({ files }) => !listed || files.length).map((one) => {
    const { files, ...card } = one, last = "days" in rule ? newest.get(one) ?? files[0] : undefined, spared = !!last && files.includes(last) && goes(last.at, 0, rule), goesNow = (f: (typeof files)[number], i: number) => f !== last && goes(f.at, i, rule);
    return { ...card, ...(spared && { spared }), keep: files.filter((f, i) => !goesNow(f, i)), remove: files.filter(goesNow) };
  }) };
  if (counts) return plan;
  const { plans } = w.tasks;
  if (plans.size >= 8) plans.delete(plans.keys().next().value!);
  plans.set(plan.token, { pc, plan });
  return plan;
}

const sumsOf = ({ rows, ...its }: TaskView): TaskSums => {
  const failed = rows.filter((r) => r.state === "failed");
  return { ...its, of: rows.length, gone: rows.filter((r) => r.state === "gone").length, failed: failed.length, bytes: rows.reduce((n, r) => n + (r.state === "gone" ? r.bytes : 0), 0), why: [...new Set(failed.flatMap((r) => r.why ?? []))] };
};

// The files of all cards of a PC on one disk, as filesPage gives them. They are put in order once for all pages: there can be a thousand of these.
function listed(pc: string, spot: string | undefined, after = "0"): FilesPage {
  const from = Number(after), rev = w.revs.get(pc) ?? 0, { listing } = w.tasks;
  if (!Number.isSafeInteger(from) || from < 0) throw new Error("다음 목록의 위치가 올바르지 않음");
  let its = listing?.pc === pc && listing.spot === spot && (from || listing.rev === rev) ? listing : undefined;
  if (!its) {
    const files = keptIn(pcOf(pc), cardsOn(pc).filter((job) => !job.wrong)).filter((file) => !spot || file.spot === spot).sort((a, b) => (a.at! < b.at! ? 1 : a.at! > b.at! ? -1 : 0));
    w.tasks.listing = its = { pc, spot, rev, files, bytes: files.reduce((n, { bytes }) => n + bytes!, 0) };
  }
  return { items: its.files.slice(from, from + PAGE), total: its.files.length, bytes: its.bytes, ...(from + PAGE < its.files.length && { next: String(from + PAGE) }) };
}

// What the page for the disks and the one for the files ask. pc: empty for the cards that are on none. Undefined: it asked for something else.
export function disksAnswer(pc: string, what: string, query: URLSearchParams, body: Record<string, unknown> = {}): unknown {
  const { rev, next, after, ...of } = Object.fromEntries(query) as Record<string, string | undefined>;
  if (what === "shelves") { const world = w; return shelfPage(rev, next, () => world.run(() => shelves(pc))); }
  if (what === "page") {
    // Asked again and again, of every PC: it is small, and stays for as long as nothing there is different.
    const its = pcOf(pc), rev = w.revs.get(pc) ?? 0, { pages } = w.tasks, known = after ? undefined : pages.get(pc);
    if (known?.rev === rev && known.pc === its) return known.page;
    const view = sight(pc), page = disksPage({ ...view, spots: view.spots.map((s) => (s.cloud ? { ...s, about: mailOn(pc) } : s)) }, after, manyIn(view));
    if (!after) pages.set(pc, { rev, pc: its, page });
    return page;
  }
  if (what === "account") return { account: pcOf(pc) && mailOn(pc) };
  if (what === "lying") { const job = w.jobs.get(of.card ?? ""), eggs = job && cardEggs(job.id); return eggs ? lyingOf(job!, eggs, { at: of.at, start: numbersOf(of.start, 1)[0], count: numbersOf(of.count, 1)[0] }) : []; }
  if (what === "lodgers") return [...w.stores.guests].filter((one) => one.pc === pc && pcOf(pc)).map((one): Lodger => ({ job: one.id, title: depotsOf(pcOf(pc)!).find((d) => d.id === one.depot)?.title ?? "영구 저장소", at: one.at }));
  if (what === "uses") { const view = sight(pc); return usesPage(view, of.spot ?? "", after, manyIn(view)); }
  if (what === "files") {
    if (!of.card) return listed(pc, of.spot, after);
    const page = filesPage({ ...sight(pc), kept: keptIn(pcOf(pc), cardsOn(pc).filter((job) => job.id === of.card && !job.wrong)) }, of, after), log = logOf(of.card);
    return page.months ? { ...page, items: page.items.map((file) => { const entry = log?.file(file.name); return entry && !entry.gone ? { ...file, key: `made ${entry.at} ${entry.message}`, entry } : file; }) } : page;
  }
  const copies = /^copies\/([\w-]+)\/page$/.exec(what)?.[1];
  if (copies) { const job = w.jobs.get(copies); if (!job) throw new Error("없는 백업"); return pageById(copiesOn(job, pc), (one) => JSON.stringify([one.name, one.title, one.made, one.bytes]), after); }
  if (what === "drop") {
    const { id, name, place, files } = body as { id: string; name: string; place: string; files?: { id: string; name: string; place: string }[] };
    if (files !== undefined) {
      if (!Array.isArray(files) || !files.length) throw new Error("삭제할 백업 파일 선택 필요");
      return sumsOf(begin(pc, files.map(({ id, name, place }): Row => ({ job: id, name, place, bytes: 0, state: "waits" })), gone));
    }
    return structuredClone(begin(pc, [{ job: id, name, place, bytes: 0, state: "waits" }], (row) => {
      if (!place.startsWith(STORE_PLACE + OURS)) return gone(row);
      row.bytes = removeVisitor(pc, id, place, name);
      row.state = "gone";
    }));
  }
  const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("base64url"), told = (plan: Preview) => {
    if (body.sums !== true) return plan;
    const its = previewSums(plan, () => false, digest), stores = new Set(plan.cards.flatMap(({ id, store, remove }) => (remove.length ? [store ?? diskOf(w.jobs.get(id)!)] : [])));
    return { ...its, sums: { ...its.sums, stores: stores.size } };
  };
  const retention = what === "retention/preview" || what === "retention/apply";
  const all = retention && allOf(body);
  if (retention && !all && (body.where === "main" || body.where === "copies") && body.days === undefined) {
    if (typeof body.n !== "number" || !Number.isSafeInteger(body.n) || body.n < 1) throw new Error("1 이상의 정수 입력 필요");
  }
  if (what === "retention/preview") {
    const days = daysOf(body);
    const { n, where, free, listed, spot } = body as { n: number; where?: string; free?: boolean; listed?: Listed[]; spot?: string };
    if (whereOf(where) === "spot") {
      if (!spot || !pcOf(pc)?.disks.some((d) => d.id === spot) || !listed?.length || !free) throw new Error("디스크 확인 불가");
      if (!all && !days && (!Number.isSafeInteger(n) || n < 1)) throw new Error("1 이상의 정수 입력 필요");
      return told(preview(pc, all ? { all: true } : days ? byDays(days) : { n }, spot === COPIES, true, listed, spot));
    }
    if (body.sums === true && !listed) return long(w, cleanPreview(pc, where === "copies" ? "copies" : "main", all ? { all: true } : days ? byDays(days) : { n }, !!free, !!free && body.counts === true));
    return told(preview(pc, all ? { all: true } : days ? byDays(days) : { n }, where === "copies", !!free, listed, undefined, !!free && body.counts === true && body.sums === true));
  }
  if (what === "retention/apply") {
    const { token, where, spot, confirmed } = body as { spot?: string; token: string; where: unknown; confirmed: boolean };
    const { cleans } = w.tasks, clean = cleans.tickets.get(token), days = daysOf(body);
    if (clean) {
      cleans.tickets.delete(token);
      const same = "all" in clean.rule ? all : "days" in clean.rule ? clean.rule.days === days : !all && !days && clean.rule.n === body.n;
      if (!same || clean.where !== whereOf(where) || confirmed !== true) throw new Error("백업이나 선택 범위가 변경됨. 다시 확인 필요");
      if (busyOn(pc)) throw new Error(BUSY);
      return long(w, cleanBegin(pc, clean));
    }
    const ticket = w.tasks.plans.get(token);
    w.tasks.plans.delete(token);
    if (!ticket || all !== token.startsWith(allPrefix(whereOf(where))) || (days ? !token.startsWith(dayPrefix(whereOf(where), days)) : token.includes(":days:")) || ticket.pc !== pc || ticket.plan.where !== whereOf(where) || ticket.plan.spot !== spot || confirmed !== true) throw new Error("백업이나 선택 범위가 변경됨. 다시 확인 필요");
    if (ticket.plan.cards.some((c) => w.jobs.get(c.id)?.placeOff && c.remove.some((r) => !r.place?.startsWith(STORE_PLACE)))) throw new Error("백업이나 선택 범위가 변경됨. 다시 확인 필요");
    const task = begin(pc, ticket.plan.cards.flatMap(({ id: job, remove }) => remove.map(({ name, place }) => ({ job, name, ...(place && { place }), bytes: 0, state: "waits" as const }))), gone);
    return body.sums === true ? sumsOf(task) : structuredClone(task);
  }
  const [, id, then] = /^task\/([\w-]+)(?:\/(stop|sums))?$/.exec(what) ?? [];
  if (!id) return;
  const clean = w.tasks.cleans.by.get(pc);
  if (clean?.sums.id === id) { if (then !== "stop") return structuredClone(clean.sums); cleanStop(pc); return { ok: true }; }
  const going = w.tasks.by.get(pc);
  if (!going || going.task.id !== id) throw new Error("없는 작업");
  if (then === "stop") {
    if (!going.task.over) { clearInterval(going.timer); Object.assign(going.task, { over: true, stopped: true }); going.at = new Date().toISOString(); stir(pc, true); }
    return { ok: true };
  }
  return then ? sumsOf(going.task) : structuredClone(going.task);
}
