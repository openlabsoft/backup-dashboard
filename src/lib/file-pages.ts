import { type Lane, laneAt, laneEgg, laneOf, lanesOf, type LaneView, storeOfLane } from "./card-lanes";
import { readLog } from "./read-log";
import { randomBytes } from "node:crypto";
import type { DisksView, SpotView } from "./disk-view";
import { cut, type Egg, type Files, type Known, madeKey, markOf, separate, Shelves, type Side, type Spot } from "./file-eggs";
import { byStore, placeOf, storeKey, type TimelineRow } from "./file-stores";
import { wordOf } from "./file-kind";
import { LANGUAGES } from "./languages";
import { TYPE_NAME } from "./names";
import { PAGE } from "./pages";
import { placesOf } from "./places";
import { digest } from "./retention";
import { type Card, type Made, makers, shelve, type Shelf as File, type ShelfPage } from "./shelves";
import type { JobView, LogEntry, PcView } from "./types";
import { type Far, type Lined, type Match, type On, STEP, type Which } from "./virtual/files";
import { HERE, OURS } from "./virtual-id";

// The backup files of all PCs for the page, only as much of them as it shows: put together, sorted and looked through here. What is real and what is virtual goes the very same way, only that who is asked for it differs, see files.controller.ts.
// All pages of one round are of the same look at the PCs. `rev` tells which one it is.
const WAIT = 1500; // ms that the first look at the PCs is waited for. After that it is told what is there so far
const KEEP = 3 * 60 * 1000; // ms after anything of a round was asked for
const AT_ONCE = 6; // pages of one PC that are asked for at the same time
const TOO_OLD = "이 PC의 대시보드 버전이 낮아 백업 파일을 볼 수 없음";
const DAY = 24 * 60 * 60 * 1000;
const BANDS = 8; // lines of eggs of one card at most, as ROWS_PER_PAGE in Files.tsx

// ---- What is on each PC

export type Ask = <T>(pc: string, url: string) => Promise<T>;
type Looking = { now?: Promise<void>; next?: Promise<void> };
// What was read of some PCs, for as long as it is looked at. One for what is real, and one for each virtual world.
export class Inventory {
  readonly by = new Map<string, Files>();
  readonly wrong = new Map<string, string>();
  readonly made: Known["made"] = new Map();
  private readonly looks = new Map<string, Looking>();
  private readonly older = new Map<string, number>();
  private olds = 0;
  constructor(private readonly ask: Ask) {}

  busy = (pc: string) => !!this.looks.get(pc)?.now;
  // Looks at a PC. What is asked for while it is being looked at may be about something newer, so then it is looked at once more.
  look(pc: string, jobs: JobView[]): Promise<void> {
    let its = this.looks.get(pc);
    if (!its) this.looks.set(pc, its = {});
    const mine = its;
    const begin = () => (mine.now = this.read(pc, jobs).finally(() => { mine.now = undefined; }));
    if (!mine.now) return begin();
    return mine.next ??= mine.now.then(() => { mine.next = undefined; return begin(); });
  }
  waits = (pc: string) => this.looks.get(pc)?.next ?? this.looks.get(pc)?.now;

  private async read(pc: string, jobs: JobView[]) {
    try {
      const its = await this.filesOn(pc, jobs, this.by.get(pc)?.rev);
      if (its) this.by.set(pc, its);
      this.wrong.delete(pc);
    } catch (e) { this.wrong.set(pc, (e as Error).message); }
  }
  // A PC with an older version has no such addresses.
  private async paged<T>(pc: string, url: string, old: () => Promise<T>): Promise<T> {
    const key = pc + " " + url.split("?")[0].replace(/^\/api\/jobs\/[^/]+\/log\//, "/api/jobs/:id/log/");
    if ((this.older.get(key) ?? 0) > Date.now()) return old();
    try { return await this.ask<T>(pc, url); } catch (e) {
      if (!/^Cannot (GET|POST) /.test((e as Error).message)) throw e;
      this.older.set(key, Date.now() + 60_000);
      return old();
    }
  }
  private logOf = (job: JobView) => readLog(job.id, (url) => this.ask(job.pc ?? "", url)).catch(() => job.log); // a missing log must not hide the files found on disk

  // Undefined: nothing is different.
  private async filesOn(pc: string, jobs: JobView[], rev?: string): Promise<Files | undefined> {
    const old = async (): Promise<ShelfPage & { whole?: Files }> => {
      const view = await this.ask<DisksView>(pc, "/api/disks");
      if (!view.kept) throw new Error(TOO_OLD);
      const logs = new Map(await Promise.all(jobs.map(async (job) => [job.id, cardOf(job, await this.logOf(job))] as const))), { files, problems } = shelve(view, (id) => logs.get(id));
      const mark = `old ${digest([files, problems, view.ships, view.checkedDepots])}`, none = { total: files.length, files: [], entries: [], spots: [] };
      if (mark === rev) return { rev: mark, same: true, ...none };
      return { rev: mark, ...none, whole: { rev: mark, files, spots: new Map(view.spots.map((s) => [s.id, s])), problems, ships: !!view.ships, checked: view.checkedDepots ?? [], whole: true } };
    };
    let page = await this.paged(pc, `/api/disks/shelves${rev ? `?${new URLSearchParams({ rev })}` : ""}`, old);
    if ("whole" in page && page.whole) return page.whole;
    if (page.same) { const had = this.by.get(pc); if (had) had.soon = page.soon; return; }
    const its: Files = { soon: page.soon, rev: page.rev, files: [], spots: new Map(), problems: page.problems ?? [], ships: !!page.ships, checked: page.checkedDepots ?? [], whole: true };
    const put = ({ files, entries, spots }: ShelfPage) => {
      for (const spot of spots) its.spots.set(spot.id, spot);
      for (const { nth, ...file } of files) its.files.push(nth === undefined ? file : { ...file, entry: entries[nth] });
    };
    // Every page says where the next one begins, and how many files there are: so several can be on their way.
    const { total } = page, more = (from: number) => this.ask<ShelfPage>(pc, `/api/disks/shelves?${new URLSearchParams({ rev: its.rev, next: String(from) })}`);
    put(page);
    while (page.next) {
      const from = Number(page.next), starts = Array.from({ length: AT_ONCE }, (_, i) => from + i * PAGE).filter((at) => at === from || at < total);
      const some = await Promise.all(starts.map(more));
      some.forEach(put);
      page = some[some.length - 1];
    }
    return its;
  }

  // Whose backup the files are that lie on another PC, as the log of their card says.
  async learn(job: JobView, names: string[]) {
    const as = markOf(job), missing = [...new Set(names)].filter((name) => this.made.get(madeKey(job.id, name))?.as !== as);
    for (let i = 0; i < missing.length; i += PAGE) {
      const some = missing.slice(i, i + PAGE);
      try {
        const { made } = await this.paged<{ made: (Made & { name: string })[] }>(job.pc ?? "", `/api/jobs/${job.id}/log/named?${new URLSearchParams(some.map((name) => ["name", name]))}`, async () => {
          const make = makers(cardOf(job, await this.logOf(job)));
          return { made: some.map((name) => ({ name, ...make({ place: "", name, state: "ok", guest: {} as never }) })) };
        });
        for (const { name, ...one } of made) this.made.set(madeKey(job.id, name), { ...one, as });
      } catch { return; }
    }
  }
  // Of PCs that are not there any more nothing stays.
  only(pcs: Set<string>) {
    for (const all of [this.by, this.wrong]) for (const pc of all.keys()) if (!pcs.has(pc)) all.delete(pc);
    for (const [pc, { now }] of this.looks) if (!now && !pcs.has(pc)) this.looks.delete(pc);
  }
}
const cardOf = (job: JobView, log: LogEntry[]): Card => ({ places: placesOf(job).map((p) => p.id), sync: job.method === "sync", log });

// ---- One round

// views: virtual cards as the page shows them. It does not hold those, so every answer has the ones with it that it speaks of.
// Who looks: `key` is another one for each virtual world, so that nobody gets a round of somebody else. list, jobs: all there are, in the order of the page.
// far: the virtual cards that go by the rule. They are not among the jobs, and none of their files is made before it is asked for: see virtual/files.ts. kept: what the other virtual cards have on a PC. now, run: work for the virtual world, at once or in small parts.
export type Virtual = { far: (pcs: Set<string>) => Far; kept: (pc: string) => Files; places: () => Map<string, number>; now: <T>(work: () => T) => T; run: <T>(work: Generator<void, T>) => Promise<T> };
export type Viewer = { virtual?: Virtual; key: object; all: () => { list: PcView[]; jobs: JobView[] }; inventory: (pc: string) => Inventory; views: (ids: string[]) => Record<string, JobView> };
type Round = ReturnType<Shelves["of"]> & { key: object; rev: string; list: PcView[]; several: boolean; more: boolean; soon: boolean; views: Map<string, unknown>; far?: Far; places: Map<string, number>; on: Virtual | undefined; timer?: NodeJS.Timeout };
type Looker = { shelves: Shelves; last?: Round };
const lookers = new WeakMap<object, Map<string, Looker>>();
const rounds = new Map<string, Round>();
const START = randomBytes(6).toString("base64url");
let made = 0;

function hold(round: Round) {
  clearTimeout(round.timer);
  rounds.set(round.rev, round);
  round.timer = setTimeout(() => rounds.delete(round.rev), KEEP).unref();
  return round;
}
function roundOf({ key }: Viewer, rev?: string) {
  const round = rev ? rounds.get(rev) : undefined;
  return round?.key === key ? hold(round) : undefined;
}

const sameAs = (a: string[], b: string[]) => a.length === b.length && a.every((one, i) => one === b[i]);
// pcs: those that are shown.
async function look(viewer: Viewer, pcs: string[], again: boolean): Promise<Round> {
  const { key, inventory, virtual } = viewer, on = new Set(pcs), shown = JSON.stringify(pcs.toSorted());
  const { list: every, jobs: cards } = viewer.all(), list = every.filter(({ id }) => on.has(id)), jobs = cards.filter((job) => on.has(job.pc ?? ""));
  const drawn = (pc: string) => !!virtual && pc.startsWith(OURS);
  const asked = [...list.filter((p) => p.online && !drawn(p.id)).map(({ id }) => id), ...(jobs.some((job) => job.id.startsWith(OURS)) ? [HERE] : [])];
  const byPc = Map.groupBy(cards.filter((job) => !job.draft), (job) => job.pc ?? "");
  const going = asked.map((pc) => { const its = inventory(pc); return again || (!its.by.has(pc) && !its.wrong.has(pc) && !its.busy(pc)) ? its.look(pc, pc === HERE ? [] : byPc.get(pc) ?? []) : its.waits(pc); });
  let more = false, timer: NodeJS.Timeout | undefined;
  await Promise.race([Promise.all(going), new Promise((done) => { timer = setTimeout(() => { more = true; done(null); }, WAIT); })]);
  clearTimeout(timer);

  const by: Known["by"] = new Map(), wrong: Known["wrong"] = new Map(), told: Known["made"] = new Map();
  for (const pc of asked) {
    const its = inventory(pc), files = its.by.get(pc), problem = its.wrong.get(pc);
    if (files) by.set(pc, files);
    if (problem) wrong.set(pc, problem);
  }
  if (virtual) virtual.now(() => { for (const { id, online } of list) if (online && drawn(id)) by.set(id, virtual.kept(id)); });
  const byId = new Map(jobs.map((job) => [job.id, job])), guests = new Map<string, string[]>();
  for (const { files } of by.values()) for (const { guest, job, name } of files) if (guest && byId.has(job)) { const names = guests.get(job); if (names) names.push(name); else guests.set(job, [name]); }
  await Promise.all([...guests].map(([id, names]) => inventory(id.startsWith(OURS) ? HERE : "").learn(byId.get(id)!, names)));
  for (const [id, names] of guests) { const from = inventory(id.startsWith(OURS) ? HERE : "").made; for (const name of names) { const one = from.get(madeKey(id, name)); if (one) told.set(madeKey(id, name), one); } }

  let all = lookers.get(key);
  if (!all) lookers.set(key, all = new Map());
  const looker: Looker = all.get(shown) ?? { shelves: new Shelves() };
  all.delete(shown);
  all.set(shown, looker);
  while (all.size > 4) all.delete(all.keys().next().value!);
  const now = looker.shelves.of(list, jobs, { by, wrong, made: told }), { last } = looker, far = virtual?.now(() => virtual.far(on)), places = virtual?.now(virtual.places) ?? new Map<string, number>();
  for (const { job } of now.shelves) if (!places.has(job.id)) places.set(job.id, byId.has(job.id) ? -1 : Infinity);
  const names = list.map(({ id, name }) => `${id} ${name}`), saying = ({ checked, ships, problems }: typeof now) => JSON.stringify([[...checked].map(([pc, its]) => [pc, [...its]]), [...ships], problems]);
  const soon = [...by.values()].some(({ files, soon }) => soon || files.some((file) => file.bytes === null));
  if (last && last.far?.key === far?.key && last.shelves.length === now.shelves.length && last.shelves.every((shelf, i) => shelf === now.shelves[i]) && sameAs(last.list.map(({ id, name }) => `${id} ${name}`), names) && saying(last) === saying(now)) {
    last.more = more;
    last.soon = soon;
    return hold(last);
  }
  // What was found of so many cards is not kept for long.
  if (far) { const olds = [...rounds.values()].filter((one) => one.key === key && one.far); for (const old of olds.slice(0, -2)) { clearTimeout(old.timer); rounds.delete(old.rev); } }
  return hold(looker.last = { ...now, far, places, on: virtual, key, rev: `${START}${++made}`, list, several: every.length > 1, more, soon, views: new Map() });
}

// ---- What is looked for in it

// find: words; place, period: as the page has them; now: when the page was opened; view: which of the four ways; split: every place by itself; side: only where they were saved, or only the copy stores.
export type Wanted = { rev?: string; find?: string; place?: string; period?: string; now?: string; lang?: string; zone?: string; view?: string; of?: string; split?: string; side?: string; from?: string; count?: string; rows?: string };
const PERIODS: Record<string, (days: number) => boolean> = { 7: (d) => d <= 7, 30: (d) => d <= 30, old: (d) => d > 30 };

const texts = new Map<string, WeakMap<Egg, string>>();
function zoneOf(lang = "ko", zone?: string) {
  const language = LANGUAGES.some(([id]) => id === lang) ? lang : "ko";
  let timeZone = zone || undefined;
  try { new Intl.DateTimeFormat("en", { timeZone }); } catch { timeZone = undefined; }
  return { language, timeZone };
}
// What can be read of a time.
function datesIn(lang?: string, zone?: string) {
  const { language, timeZone } = zoneOf(lang, zone);
  const long = new Intl.DateTimeFormat(language, { timeZone, month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }), day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return (date: Date) => { const whole = day.format(date), [, month, on] = whole.split("-").map(Number); return [long.format(date), `${month}월 ${on}일`, `${month}.${on}`, `${month}/${on}`, whole]; };
}
function wordsIn(lang?: string, zone?: string) {
  const { language, timeZone } = zoneOf(lang, zone);
  const key = `${language} ${timeZone}`, known = texts.get(key) ?? new WeakMap<Egg, string>();
  texts.set(key, known);
  if (texts.size > 20) texts.delete(texts.keys().next().value!);
  const dates = datesIn(lang, zone);
  return (egg: Egg) => {
    let text = known.get(egg);
    if (text !== undefined) return text;
    const { job, at, name, spots } = egg, date = at ? new Date(at) : undefined;
    text = [name, ...spots.flatMap((s) => [s.file.name, s.name]), job.name, TYPE_NAME[job.type], job.type, ...spots.map((s) => wordOf(s.form)), ...(date ? dates(date) : [])].join(" ").normalize("NFC").toLowerCase();
    known.set(egg, text);
    return text;
  };
}

// Worked out once for each round, and only what was asked for last.
function once<T>(round: Round, key: string, work: () => T): T {
  const { views } = round, known = views.get(key) as { value: T } | undefined;
  const now = known ?? { value: work() };
  views.delete(key);
  views.set(key, now);
  while (views.size > 40) views.delete(views.keys().next().value!);
  return now.value;
}
const filterOf = ({ find = "", place = "", period = "", now = "", lang = "", zone = "" }: Wanted) => JSON.stringify([find, place, period, period && now, find && lang, find && zone]);
function matchesOf(round: Round, wanted: Wanted): TimelineRow[] {
  const { find = "", place, period = "", lang, zone } = wanted, within = Object.hasOwn(PERIODS, period) ? PERIODS[period] : undefined;
  return once(round, `matches ${filterOf(wanted)}`, () => {
    const all = round.shelves.map((shelf): TimelineRow => ({ id: shelf.job.id, shelf, eggs: shelf.eggs })), words = find.normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length && !place && !within) return all;
    const now = Number(wanted.now) || Date.now(), textOf = words.length ? wordsIn(lang, zone) : undefined, names = new Map(round.several ? round.list.map(({ id, name }) => [id, name.normalize("NFC").toLowerCase()]) : []);
    return all.flatMap((row) => {
      const pc = names.get(row.shelf.job.pc ?? "") ?? "", left = words.filter((word) => !pc.includes(word));
      const eggs = row.eggs.filter((egg) => {
        if (within && !(egg.at && within((now - Date.parse(egg.at)) / DAY))) return false;
        if (place && !egg.spots.some((s) => placeOf(s) === place)) return false;
        return !left.length || left.every((word) => textOf!(egg).includes(word));
      });
      return eggs.length ? [{ ...row, eggs }] : [];
    });
  });
}
// The same of the virtual cards that go by the rule, reckoned once.
const found = (round: Round, wanted: Wanted): Promise<Match> => once(round, `far ${filterOf(wanted)}`, () => {
  const { find = "", place, period = "", lang, zone } = wanted, all = find.normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean), days = Object.hasOwn(PERIODS, period) ? period : "", now = Number(wanted.now) || Date.now();
  const dates = all.length ? datesIn(lang, zone) : undefined, said = (at: number) => dates!(new Date(at)).join(" ").normalize("NFC").toLowerCase();
  const its = round.on!.run(round.far!.match({ place: place || undefined, ...(all.length && { words: { all, dates: said } }), ...(days === "old" ? { to: now - 30 * DAY } : days && { from: now - Number(days) * DAY }) }));
  its.catch(() => round.views.clear());
  return its;
});
const placeAt = (round: Round, { shelf }: TimelineRow) => round.places.get(shelf.job.id) ?? -1;
// Rows as they stand together: those that are here, and the numbers of the virtual cards between them. blocks: some of these cards, by their PC.
type Block = { from: number; many: number; cards: () => Iterable<{ i: number; n: number }>; numberOf: (i: number) => number };
type Mixed = TimelineRow | { n: number; many: number };
const isRow = (one: Mixed): one is TimelineRow => "shelf" in one;
function mixed(round: Round, rows: TimelineRow[], blocks: Block[], from: number, count: number): Mixed[] {
  const some: Mixed[] = [];
  let next = 0, past = 0;
  const add = (one: () => Mixed) => { if (past++ >= from) some.push(one()); return some.length < count; };
  for (const { from: first, many, cards, numberOf } of blocks) {
    while (next < rows.length && placeAt(round, rows[next]) < first) { const row = rows[next++]; if (!add(() => row)) return some; }
    let end = next;
    while (end < rows.length && placeAt(round, rows[end]) < first + STEP) end++;
    if (past + many + end - next <= from) { past += many + end - next; next = end; continue; }
    for (const { i, n } of cards()) {
      while (next < end && placeAt(round, rows[next]) < first + i) { const row = rows[next++]; if (!add(() => row)) return some; }
      if (!add(() => ({ n: numberOf(i), many: n }))) return some;
    }
  }
  while (next < rows.length) { const row = rows[next++]; if (!add(() => row)) return some; }
  return some;
}
const blockOf = ({ far }: Round, m: Match, on: On): Block => ({ from: far!.pcs[on.at].order * STEP, many: on.cards, cards: () => far!.cardsOn(m, on), numberOf: (i) => far!.numberAt(on.at, i) });

const count = (rows: TimelineRow[]) => rows.reduce((n, row) => n + row.eggs.length, 0);
// What of a row lies on one side. Which eggs these are is worked out once for each row, and what they look like there only for those that are seen.
const sideOf = (value: unknown): Side | undefined => (value === "main" || value === "copies" ? value : undefined);
const liesOn = (egg: Egg, side: Side, place?: string) => egg.spots.some((s) => s.copy === (side === "copies") && (!place || placeOf(s) === place));
// The files of a card in each of its stores. Which these are is worked out once for each row, and what they look like there only for those that are seen: spots has the one of each egg.
type Held = LaneView & { eggs: Egg[]; spots: Spot[] };
const lanes = new WeakMap<TimelineRow, Map<string, Held>>();
function lanesIn(row: TimelineRow, place?: string): Map<string, Held> {
  const known = lanes.get(row);
  if (known) return known;
  const its = new Map<string, Held>(), begin = (one: Lane): Held => ({ ...one, n: 0, bytes: 0, eggs: [], spots: [] });
  for (const one of lanesOf(row.shelf.job)) its.set(one.key, begin(one));
  for (const egg of row.eggs) for (const spot of egg.spots) {
    if (place && placeOf(spot) !== place) continue;
    const key = laneOf(spot);
    let one = its.get(key);
    if (!one) its.set(key, one = begin(laneAt(spot)));
    one.n = one.eggs.push(egg);
    one.spots.push(spot);
    one.bytes += spot.file.bytes ?? 0;
  }
  // Where one place is looked for, the others say nothing.
  if (place) for (const [key, { n }] of its) if (!n) its.delete(key);
  lanes.set(row, its);
  return its;
}
const inOrder = <T extends LaneView>(all: T[]) => [...all.filter((one) => !one.copy), ...all.filter((one) => one.copy)];
const newest = (a: Egg, b: Egg) => ((a.at ?? "") < (b.at ?? "") ? 1 : (a.at ?? "") > (b.at ?? "") ? -1 : 0);
// Every file of one side by itself, where one place is looked for only those there.
const filesAt = (egg: Egg, side: Side, place?: string) => separate(cut(egg, side)).filter((one) => !place || placeOf(one.spots[0]) === place);
// With a side they still have all of their places: cut() leaves only those there.
const filesOf = (round: Round, wanted: Wanted): Egg[] => once(round, `files ${wanted.split === "yes"} ${sideOf(wanted.side)} ${filterOf(wanted)}`, () => {
  const side = sideOf(wanted.side);
  if (side) { const all = filesOf(round, { ...wanted, split: "", side: "" }).filter((egg) => liesOn(egg, side, wanted.place)); return wanted.split === "yes" ? all.flatMap((egg) => filesAt(egg, side, wanted.place)) : all; }
  if (wanted.split === "yes") return filesOf(round, { ...wanted, split: "" }).flatMap(separate);
  return matchesOf(round, wanted).flatMap((row) => row.eggs).sort(newest);
});

const now = <T>(round: Round, work: () => T): T => (round.on ? round.on.now(work) : work());
const whole = (value: string | undefined, or: number, most = Number.MAX_SAFE_INTEGER) => { const n = Number(value ?? or); return Number.isSafeInteger(n) && n >= 0 ? Math.min(n, most) : or; };
const onPcs = (round: Round, wanted: Wanted) => once(round, `pcs ${filterOf(wanted)}`, () => Map.groupBy(matchesOf(round, wanted), ({ shelf }) => shelf.job.pc ?? ""));
// The cards of the pages that are open: one page of all cards, or one of each PC that is unfolded. Without pages it is all of them. Only these can be tidied up.
export type Scope = { view?: unknown; size?: unknown; page?: unknown; pcs?: unknown };
async function scopeOf(round: Round, wanted: Wanted, { size, page, pcs }: Scope): Promise<Mixed[]> {
  const all = matchesOf(round, wanted), m = round.far && await found(round, wanted), nth = (n: unknown) => { if (!Number.isSafeInteger(n) || (n as number) < 1) throw new Error("목록의 위치가 올바르지 않음"); return n as number; };
  const blocks = m ? m.on.map((on) => blockOf(round, m, on)) : [], some = (rows: TimelineRow[], its: Block[], from = 0, many = Infinity): Mixed[] => (its.length ? now(round, () => mixed(round, rows, its, from, many)) : rows.slice(from, from + many));
  if (page === undefined && pcs === undefined) return some(all, blocks);
  const many = nth(size);
  if (pcs === undefined) return some(all, blocks, (nth(page) - 1) * many, many);
  if (!Array.isArray(pcs)) throw new Error("PC 선택 필요");
  const by = onPcs(round, wanted), at = new Map(round.far?.pcs.map(({ id }, i) => [id, i]));
  return (pcs as [string, number][]).flatMap(([pc, n]) => some(by.get(pc) ?? [], at.has(pc) ? [blocks[at.get(pc)!]] : [], (nth(n) - 1) * many, many));
}
const chosen = ({ view, place }: Wanted) => (spot: Spot) => (view === "stores" || spot.copy) && (!place || placeOf(spot) === place);
const storesOf = (round: Round, wanted: Wanted) => once(round, `stores ${wanted.view === "stores"} ${filterOf(wanted)}`, () => byStore(matchesOf(round, wanted), chosen(wanted)));

// ---- The answers

const known = <T>(value: T): T | undefined => value || undefined;
export type Count = { n: number; bytes: number };
export type RowView = Count & { id: string; job: string; lanes?: LaneView[] }; // lanes: the stores of a card, not of those in one store
type SpotOn = Omit<Spot, "spot"> & { spot: number };
export type EggView = Omit<Egg, "job" | "spots" | "also"> & { job: string; spots: SpotOn[]; also?: SpotOn[] };
export type EggsView = Views & { eggs: EggView[]; spots: SpotView[] };
const sumOf = (eggs: Egg[]) => eggs.reduce((all, egg) => all + egg.spots.reduce((n, s) => n + (s.file.bytes ?? 0), 0), 0);
const rowView = (row: TimelineRow, whole: boolean, place?: string): RowView => {
  const { id, shelf, eggs } = row;
  return { id, job: shelf.job.id, n: eggs.length, bytes: sumOf(eggs), ...(whole && { lanes: inOrder([...lanesIn(row, place).values()]).map(({ eggs: _, spots: __, ...lane }) => { void [_, __]; return lane; }) }) };
};
// store: when it is only what lies in one.
function farView(round: Round, m: Match, n: number, store?: string): RowView {
  const job = `${OURS}${n + 1}`, which = store === undefined ? undefined : round.far!.whichAt(store, n);
  return { id: store === undefined ? job : JSON.stringify([store, job]), job, ...round.far!.sumOf(m, n, which), ...(store === undefined && { lanes: round.far!.lanes(m, n) }) };
}
function eggsView(all: Egg[]): EggsView {
  const spots = new Map<string, number>(), told: SpotView[] = [];
  const at = ({ spot, file, ...its }: Spot): SpotOn => {
    const key = JSON.stringify(spot);
    let nth = spots.get(key);
    if (nth === undefined) { spots.set(key, nth = told.length); told.push(spot); }
    const { entry, key: _, dir, store, sync, nth: __, ...left } = file as File & { nth?: number };
    void [entry, _, dir, store, sync, __];
    return { ...its, file: left, spot: nth };
  };
  const eggs = all.map(({ job, also, ...egg }): EggView => ({ ...egg, job: job.id, spots: egg.spots.map(at), ...(also?.length && { also: also.map(at) }) }));
  return { eggs, spots: told };
}

export type HeadView = {
  rev: string; more?: true; soon?: true; // more: not all PCs have answered; soon: something is still being measured
  problems: string[]; checked: [string, string[]][]; ships: string[];
  strangers: JobView[]; // cards that the page does not know
  eggs: number; files: number; bytes: number; cards: number; last?: string;
  places: { id: string; pc?: string; cloud?: SpotView["cloud"]; name?: string; about?: string }[];
};
async function headOf(round: Round, jobs: JobView[]): Promise<HeadView> {
  const { rev, shelves, problems, checked, ships, soon } = round;
  const its = { ...once(round, "head", () => {
    const places = new Map<string, HeadView["places"][number]>();
    let eggs = 0, files = 0, bytes = 0, last = "";
    for (const shelf of shelves) for (const egg of shelf.eggs) {
      eggs++;
      files += egg.spots.length;
      if (egg.at && egg.at > last) last = egg.at;
      for (const s of egg.spots) { bytes += s.file.bytes ?? 0; const id = placeOf(s); if (!places.has(id)) places.set(id, { id, ...(s.drive ? { cloud: s.spot.cloud, about: s.spot.about } : { name: s.spot.name, pc: s.pc }) }); }
    }
    return { eggs, files, bytes, last: known(last), cards: shelves.length, places: [...places.values()] };
  }) };
  if (round.far) {
    const { far } = round, more = await once(round, "far head", async () => round.on!.run(far.head(await found(round, {})))), places = new Map([...more.places, ...its.places].map((one) => [one.id, one as HeadView["places"][number]]));
    Object.assign(its, { eggs: its.eggs + more.eggs, files: its.files + more.files, bytes: its.bytes + more.bytes, cards: its.cards + more.cards, last: known([its.last ?? "", more.last].sort()[1]), places: [...places.values()] });
  }
  const all = new Set(jobs.map((job) => job.id));
  return { rev, more: known(round.more) as true | undefined, soon: known(soon) as true | undefined, problems, checked: [...checked].map(([pc, stores]) => [pc, [...stores]]), ships: [...ships], strangers: shelves.flatMap(({ job }) => (all.has(job.id) ? [] : [job])), ...its };
}

export const GONE = "백업 파일 목록이 바뀜";
// again: looks at the PCs once more. Without it, it only waits for those that have not answered yet.
export async function filesHead(viewer: Viewer, pcs: string[], rev: string | undefined, again: boolean) {
  const round = await look(viewer, pcs, again);
  return round.rev === rev ? { rev: round.rev, same: true as const, more: known(round.more), soon: known(round.soon) } : headOf(round, viewer.all().jobs);
}
function held(viewer: Viewer, wanted: Wanted) {
  const round = roundOf(viewer, wanted.rev);
  if (!round) throw new Error(GONE);
  return round;
}

// How many there are of what is looked for, and on which PCs. Of the stores: what lies in each.
export type FoundView = { eggs: number; files: number; cards: number; pcs: [string, number][]; stores: { id: string; cards: number; files: number; bytes: number }[] };
export async function filesFound(viewer: Viewer, wanted: Wanted): Promise<FoundView> {
  const round = held(viewer, wanted), { far } = round, m = far && await found(round, wanted);
  return once(round, `found ${wanted.view === "stores"} ${filterOf(wanted)}`, async () => {
    const all = matchesOf(round, wanted), pcs = new Map([...onPcs(round, wanted)].map(([pc, rows]) => [pc, rows.length])), stores = new Map([...storesOf(round, wanted)].map(([id, rows]) => [id, { id, cards: rows.length, files: count(rows), bytes: rows.reduce((n, row) => n + sumOf(row.eggs), 0) }]));
    if (m) {
      for (const { at, cards } of m.on) if (cards) pcs.set(far!.pcs[at].id, (pcs.get(far!.pcs[at].id) ?? 0) + cards);
      for (const one of await round.on!.run(far!.stores(m, wanted.view === "stores"))) { const its = stores.get(one.id); stores.set(one.id, its ? { id: one.id, cards: its.cards + one.cards, files: its.files + one.files, bytes: its.bytes + one.bytes } : one); }
    }
    const { place } = wanted, files = all.reduce((sum, { eggs }) => eggs.reduce((n, { spots }) => n + (place ? spots.filter((s) => placeOf(s) === place).length : spots.length), sum), 0);
    return { eggs: count(all) + (m?.eggs ?? 0), files: files + (m ? now(round, () => far!.many(m, "main", true) + far!.many(m, "copies", true)) : 0), cards: all.length + (m?.cards ?? 0), pcs: [...pcs], stores: [...stores.values()] };
  });
}

// Some of the shelves. of: "cards" for those of all PCs, "pc <id>" for those of one, "store <key>" for those in one store.
type Views = { views?: Record<string, JobView> };
const viewsOf = (viewer: Viewer, ids: string[]): Views => { const its = [...new Set(ids)].filter((id) => id.startsWith(OURS)); return its.length ? { views: viewer.views(its) } : {}; };
export type RowsView = Views & { total: number; rows: RowView[] };
type Some = { rows: TimelineRow[]; blocks: Block[]; view: (one: Mixed) => RowView };
async function shelvesOf(round: Round, wanted: Wanted): Promise<Some> {
  const { of = "cards" } = wanted, { far } = round, m = far && await found(round, wanted), store = of.startsWith("store ") ? of.slice(6) : undefined, pc = of.startsWith("pc ") ? of.slice(3) : undefined;
  const rows = store !== undefined ? storesOf(round, wanted).get(store) ?? [] : pc !== undefined ? onPcs(round, wanted).get(pc) ?? [] : matchesOf(round, wanted);
  const view = (one: Mixed) => (isRow(one) ? rowView(one, store === undefined, wanted.place) : farView(round, m!, one.n, store));
  if (!far || !m) return { rows, blocks: [], view };
  if (store === undefined) return { rows, blocks: m.on.filter((on) => pc === undefined || far.pcs[on.at].id === pc).map((on) => blockOf(round, m, on)), view };
  const at = far.storeAt(store)?.on;
  if (at === undefined) return { rows, blocks: [], view };
  const all = await once(round, `store ${wanted.view === "stores"} ${store} ${filterOf(wanted)}`, async () => now(round, () => [...far.cardsIn(m, store, wanted.view === "stores")]));
  return { rows, blocks: [{ ...blockOf(round, m, m.on[at]), many: all.length, cards: () => all }], view };
}
const manyIn = ({ rows, blocks }: Some) => rows.length + blocks.reduce((n, { many }) => n + many, 0);
export async function filesRows(viewer: Viewer, wanted: Wanted): Promise<RowsView> {
  const round = held(viewer, wanted), some = await shelvesOf(round, wanted), from = whole(wanted.from, 0);
  const rows = now(round, () => mixed(round, some.rows, some.blocks, from, whole(wanted.count, PAGE, PAGE)).map(some.view));
  return { total: manyIn(some), rows, ...viewsOf(viewer, rows.map(({ job }) => job)) };
}

// How high the tallest page of some shelves is, in px, with `per` of them on each. line: how many eggs stand next to each other; header: what a shelf has above them; open, except: whether they are unfolded, and those that are not like the others. The measures are those of Files.module.css.
export async function filesTallest(viewer: Viewer, wanted: Wanted, { of, line, per, header, open, except }: Record<string, unknown>) {
  if (typeof of !== "string" || !Number.isSafeInteger(line) || (line as number) < 1 || !Number.isSafeInteger(per) || (per as number) < 1 || typeof header !== "number" || !Array.isArray(except)) throw new Error("목록의 위치가 올바르지 않음");
  const others = new Set(except);
  let height = 0, tallest = 0;
  const round = held(viewer, wanted), { rows, blocks } = await shelvesOf(round, { ...wanted, of }), all = now(round, () => mixed(round, rows, blocks, 0, Infinity));
  all.map((one) => (isRow(one) ? { id: one.id, n: one.eggs.length } : { id: JSON.stringify([of.slice(6), `${OURS}${one.n + 1}`]), n: one.many })).forEach(({ id, n }, index) => {
    height = index % (per as number) === 0 ? 0 : height + 9;
    const shown = (open === true) !== others.has(id), bands = Math.ceil(n / (line as number));
    height += !shown ? 14 + (header || 56) : header + 14 + 62 + (Math.min(bands, BANDS) - 1) * 74 + (bands > BANDS ? 48 : 0);
    tallest = Math.max(tallest, height);
  });
  return { tallest };
}

function* farEggs({ far }: Round, m: Match, n: number, from: number, many: number, store?: string, lane?: string): Generator<void, Egg[]> {
  const at = store ?? (lane && storeOfLane(lane)), which = at === undefined ? (lane ? "main" : undefined) : far!.whichAt(at, n), eggs = (at !== undefined && !which) || (lane && !far!.lanes(m, n).some((one) => one.key === lane && one.n)) ? [] : far!.eggs(n, far!.positions(m, n, from, many, which));
  yield;
  if (lane) return eggs.flatMap((egg) => egg.spots.filter((spot) => laneOf(spot) === lane).map((spot) => laneEgg(egg, spot)));
  return store === undefined ? eggs : byStore(eggs.length ? [{ id: "", shelf: { job: eggs[0].job, eggs }, eggs }] : [], ({ file, pc }) => !!file.depot && storeKey(pc, file.depot) === store).get(store)?.[0].eggs ?? [];
}
// Some eggs of some shelves: [[id of the shelf, from, how many, which store of a card]], never more than PAGE all together.
export async function filesEggs(viewer: Viewer, wanted: Wanted): Promise<EggsView & { counts: number[] }> {
  const round = held(viewer, wanted), rows = JSON.parse(wanted.rows ?? "[]") as [string, number, number, string?][];
  if (!Array.isArray(rows) || rows.length > PAGE || !rows.every((row) => Array.isArray(row) && typeof row[0] === "string" && Number.isSafeInteger(row[1]) && row[1] >= 0 && Number.isSafeInteger(row[2]) && row[2] >= 0)) throw new Error("목록의 위치가 올바르지 않음");
  const cards = once(round, `cards ${filterOf(wanted)}`, () => new Map(matchesOf(round, wanted).map((row) => [row.id, row])));
  let left = PAGE;
  const m = round.far && await found(round, wanted), some: Egg[][] = [];
  for (const [id, from, many, of] of rows) {
    // Those in a store have the key of the store before the id of the card.
    const [store, job] = id.startsWith("[") ? JSON.parse(id) as [string, string] : [undefined, id], row = cards.get(job), lane = store === undefined && of ? of : undefined;
    const n = row || !m ? -1 : now(round, () => round.far!.numberOf(job));
    if (n >= 0) { const its = await round.on!.run(farEggs(round, m!, n, from, Math.min(many, left), store, lane)); left -= its.length; some.push(its); continue; }
    const held = row && lane ? lanesIn(row, wanted.place).get(lane) : undefined, eggs = !row ? [] : lane ? held?.eggs ?? [] : store === undefined ? row.eggs : once(round, `shelf ${wanted.view === "stores"} ${id} ${filterOf(wanted)}`, () => byStore([row], chosen(wanted)).get(store)?.[0].eggs ?? []);
    const its = eggs.slice(from, from + Math.min(many, left)).map((egg, i) => (held ? laneEgg(egg, held.spots[from + i]) : egg));
    left -= its.length;
    some.push(its);
  }
  return { ...eggsView(some.flat()), ...viewsOf(viewer, some.flat().map(({ job }) => job.id)), counts: some.map((its) => its.length) };
}

// All files one after the other, the newest first.
export async function filesList(viewer: Viewer, wanted: Wanted): Promise<EggsView & { total: number }> {
  const round = held(viewer, wanted), from = whole(wanted.from, 0), many = whole(wanted.count, PAGE, PAGE), split = wanted.split === "yes", side = sideOf(wanted.side), { far } = round, onSide = (egg: Egg) => (side ? cut(egg, side) : egg);
  if (!far) {
    const all = filesOf(round, wanted), its = split ? all.slice(from, from + many) : all.slice(from, from + many).map(onSide);
    return { ...eggsView(its), ...viewsOf(viewer, its.map(({ job }) => job.id)), total: all.length };
  }
  const m = await found(round, wanted), others = filesOf(round, { ...wanted, split: "" }), lined = once(round, `lined ${side} ${filterOf(wanted)}`, () => others.map((egg): Lined => ({ at: Date.parse(egg.at ?? "") || 0, place: round.places.get(egg.job.id) ?? -1, weight: side ? egg.spots.filter((s) => s.copy === (side === "copies") && (!wanted.place || placeOf(s) === wanted.place)).length : egg.spots.length })));
  const its: Egg[] = [];
  for (const one of await round.on!.run(far.list(m, lined, split, from, many, side))) {
    const eggs = (one.others >= 0 ? [others[one.others]] : now(round, () => far.eggs(one.n, [one.at])));
    its.push(...(split ? eggs.flatMap((egg) => (side ? filesAt(egg, side, wanted.place) : separate(egg))).slice(one.skip, one.skip + one.take) : eggs.map(onSide)));
  }
  const total = side ? (split ? lined.reduce((n, { weight }) => n + weight, 0) : others.length) + now(round, () => far.many(m, side, split)) : split ? lined.reduce((n, { weight }) => n + weight, 0) + await once(round, `spots ${filterOf(wanted)}`, async () => (await round.on!.run(far.head(m))).files) : others.length + m.eggs;
  return { ...eggsView(its), ...viewsOf(viewer, its.map(({ job }) => job.id)), total };
}

// What can be tidied up of what is shown: at each place of each card by itself. Then the names, only when they are asked for.
// whole: all that a virtual PC has, of all its cards: these are tidied up without a name of any. n is then the most that one card has there, and stores how many of them there are.
export type GroupView = { pc: string; job: string; place: string; copy: boolean; store?: string; n: number; whole?: true; stores?: number };
type Group = GroupView & { names: string[]; far?: { n: number; which: Which } };
function groupsOf(round: Round, wanted: Wanted, scope: Scope) {
  return once(round, `groups ${JSON.stringify([wanted.view === "stores", scope.size, scope.page, scope.pcs])} ${filterOf(wanted)}`, async () => {
    const groups: Group[] = [], { view, place, find, period } = wanted, { far } = round, m = far && await found(round, wanted), all = !!far && scope.page === undefined && scope.pcs === undefined && !find?.trim() && !place && !period;
    let turn = 0;
    for (const row of all ? matchesOf(round, wanted) : await scopeOf(round, wanted, scope)) {
      if (!(++turn % 1000)) await new Promise(setImmediate);
      if (!isRow(row)) { for (const { which, ...group } of now(round, () => far!.groupsOf(m!, row.n))) groups.push({ ...group, names: [], far: { n: row.n, which } }); continue; }
      const its = new Map<string, Group>(), { shelf: { job }, eggs } = row;
      for (const egg of eggs) {
        if (egg.sync) continue;
        for (const spot of egg.spots) {
          const { file } = spot;
          if (file.guest || file.no || file.lock || (view === "stores" && !file.depot) || (place && placeOf(spot) !== place) || (all && spot.pc.startsWith(OURS))) continue;
          // What is only drawn on a real PC is unknown there.
          if (!spot.pc.startsWith(OURS) && job.id.startsWith(OURS)) continue;
          const key = JSON.stringify([spot.pc, spot.id]);
          let group = its.get(key);
          if (!group) { its.set(key, group = { pc: spot.pc, job: job.id, place: spot.id, copy: spot.copy, ...(file.depot && { store: storeKey(spot.pc, file.depot) }), n: 0, names: [] }); groups.push(group); }
          group.n = group.names.push(file.name);
        }
      }
    }
    if (all) for (const one of await round.on!.run(far.most())) groups.push({ ...one, job: "", place: "", whole: true, names: [] });
    let at = 0;
    return { groups, mark: digest([far ? round.rev : "", groups]), starts: groups.map(({ n, whole }) => { const from = at; at += whole ? 0 : n; return from; }), many: at };
  });
}
export async function filesGroups(viewer: Viewer, wanted: Wanted, scope: Scope): Promise<{ mark: string; total: number; groups: GroupView[] }> {
  const { groups, mark } = await groupsOf(held(viewer, wanted), wanted, scope), from = whole(wanted.from, 0);
  return { mark, total: groups.length, groups: groups.slice(from, from + PAGE).map(({ names: _, far: __, ...group }) => { void [_, __]; return group; }) };
}
// The names of all groups one after the other, as many as `n` says of each.
export async function filesNames(viewer: Viewer, wanted: Wanted, scope: Scope): Promise<{ total: number; names: string[] }> {
  const round = held(viewer, wanted), { groups, starts, many } = await groupsOf(round, wanted, scope), m = round.far && await found(round, wanted), from = whole(wanted.from, 0), names: string[] = [];
  let low = 0, high = groups.length;
  while (low < high) { const mid = (low + high) >> 1; if (starts[mid] + (groups[mid].whole ? 0 : groups[mid].n) <= from) low = mid + 1; else high = mid; }
  for (let i = low; i < groups.length && names.length < PAGE; i++) { const at = Math.max(0, from - starts[i]); const { far, names: its } = groups[i]; names.push(...(far ? now(round, () => round.far!.names(m!, far.n, far.which, at, PAGE - names.length)) : its.slice(at, at + PAGE - names.length))); }
  return { total: many, names };
}
