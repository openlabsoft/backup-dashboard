import { pollAfter } from "./poll";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FilesPage } from "@/lib/disk-pages";
import type { DisksView, KeptView } from "@/lib/disks";
import { type Egg, markOf, shelfOf, type Side } from "@/lib/file-eggs";
import type { EggsView, EggView, FoundView, GroupView, HeadView, RowsView, RowView } from "@/lib/file-pages";
import { PAGE } from "@/lib/pages";
import { placesOf } from "@/lib/places";
import { type Card, makers, shelve } from "@/lib/shelves";
import { fileOf } from "@/lib/steps";
import type { JobView, LogEntry, PcView } from "@/lib/types";
import { HERE, OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { at } from "./me";
import { paged, query } from "./paged";
import { heldCard, takeViews } from "./virtual-line";

export type { Egg, Shelf, Side, Spot } from "@/lib/file-eggs";

// The backup files, only as many of them as are seen: they are put together, sorted and looked through by the program, see lib/file-pages.ts.
const AGAIN = 30_000, SOON = 3000, WAITS = 300; // ms until it is asked again: usually, while something is still being measured, and while some PCs have not answered yet
const GONE = "백업 파일 목록이 바뀜"; // as file-pages.ts says it
const TOO_OLD = "이 PC의 대시보드 버전이 낮아 백업 파일을 볼 수 없음";
const cardOf = (job: JobView, log: LogEntry[]): Card => ({ places: placesOf(job).map((p) => p.id), sync: job.method === "sync", log });

// ---- What was answered

const MOST = 400, MOST_EGGS = 5000; // of the latest answers and eggs that are kept
const answers = new Map<string, unknown>(), going = new Map<string, Promise<unknown>>();
const seen = new Map<string, Egg>(); // the eggs by their id
const cards = new Map<string, JobView>(), strangers = new Map<string, JobView>();
// A virtual one is kept up to date for as long as it is held, see virtual-line.ts. After that it stays as it was last.
export const cardFor = (id: string) => (heldCard(id) ?? cards.get(id) ?? strangers.get(id))!;
function take<T extends { views?: Record<string, JobView> }>(said: T): T {
  for (const [id, job] of Object.entries(said.views ?? {})) cards.set(id, job);
  takeViews(said.views);
  return said;
}
export const eggFor = (id: string) => seen.get(id);
function keep<T>(all: Map<string, T>, key: string, value: T, most: number) {
  all.delete(key);
  all.set(key, value);
  while (all.size > most) all.delete(all.keys().next().value!);
}
// The same is never asked twice: what belongs to one look at the files stays as it is.
function read<T>(key: string, load: () => Promise<T>): Promise<T> {
  if (answers.has(key)) return Promise.resolve(answers.get(key) as T);
  let now = going.get(key) as Promise<T> | undefined;
  if (!now) going.set(key, now = load().then((value) => { keep(answers, key, value, MOST); return value; }).finally(() => going.delete(key)));
  return now;
}

export type Sought = { find?: string; place?: string; period?: string; now?: number; lang?: string; zone?: string };
// Of which look at the files and with what is looked for, as part of an address.
export type At = string;
export const atOf = (rev: string, sought: Sought): At => query({ rev, ...sought });
const from = <T,>(what: string, at: At, more: Record<string, string | number | undefined> = {}) => { const url = `/api/files/${what}${at}${query(more).replace("?", "&")}`; return read<T>(url, () => ask<T>(url)); };

// The card of an egg is always the one as it stands now.
function eggsIn(said: EggsView): Egg[] {
  const { eggs, spots } = take(said), full = (all: EggView["spots"]) => all.map((one) => ({ ...one, spot: spots[one.spot] }));
  return eggs.map(({ job, ...its }) => {
    const egg = { ...its, spots: full(its.spots), ...(its.also && { also: full(its.also) }) } as Egg;
    Object.defineProperty(egg, "job", { enumerable: true, get: () => cardFor(job) });
    keep(seen, egg.id, egg, MOST_EGGS);
    return egg;
  });
}

// ---- How many there are, and which

// view: which way to look at them: in the one by store everything counts that lies in a store, in the others only the copies.
export const readFound = (at: At, view: string) => from<FoundView>("found", at, { view });

const rowsKey = (at: At, of: string, first: number, count: number, view: string) => `rows ${at} ${of} ${first} ${count} ${view === "stores"}`;
export const hadRows = (at: At, of: string, first: number, count: number, view: string) => answers.get(rowsKey(at, of, first, count, view)) as RowsView | undefined;
export const readRows = (at: At, of: string, first: number, count: number, view: string) => read(rowsKey(at, of, first, count, view), () => allRows(at, of, first, count, view));
async function allRows(at: At, of: string, first: number, count: number, view: string): Promise<RowsView> {
  const rows: RowView[] = [];
  let total = 0;
  for (let left = count, next = first; left > 0; left -= PAGE, next += PAGE) {
    const some = await ask<RowsView>(`/api/files/rows${at}${query({ of, from: next, count: Math.min(PAGE, left), ...(of.startsWith("store ") && { view }) }).replace("?", "&")}`);
    rows.push(...take(some).rows);
    total = some.total;
    if (next + PAGE >= total) break;
  }
  return { total, rows };
}
export type Shape = { of: string; line: number; per: number; header: number; open: boolean; except: string[] };
export const readTallest = (at: At, view: string, how: Shape) => { const url = `/api/files/tallest${at}&view=${view}`; return read(`${url} ${JSON.stringify(how)}`, () => ask<{ tallest: number }>(url, "POST", how)); };
export type List = { total: number; eggs: Egg[] };
const listKey = (at: At, side: Side, split: boolean, first: number, count: number) => `list ${at} ${side} ${split} ${first} ${count}`;
export const hadList = (at: At, side: Side, split: boolean, first: number, count: number) => answers.get(listKey(at, side, split, first, count)) as List | undefined;
export function readList(at: At, side: Side, split: boolean, first: number, count: number): Promise<List> {
  return read(listKey(at, side, split, first, count), async () => {
    const eggs: Egg[] = [];
    let total = 0;
    for (let left = count, next = first; left > 0; left -= PAGE, next += PAGE) {
      const some = await ask<EggsView & { total: number }>(`/api/files/list${at}${query({ side, split: split ? "yes" : "", from: next, count: Math.min(PAGE, left) }).replace("?", "&")}`);
      eggs.push(...eggsIn(some));
      total = some.total;
      if (next + PAGE >= total) break;
    }
    return { total, eggs };
  });
}

// What can be tidied up, and the names of it once somebody wants to.
export type Tidying = { mark: string; groups: GroupView[] };
// The pages that are open: one of all cards, or one of each PC that is unfolded. Without them it is everything that was looked for.
export type Scope = { view: string; size?: number; page?: number; pcs?: [string, number][] };
const every = async <T, K extends string>(what: K, at: At, scope: Scope) => {
  type Said = { total: number; mark?: string } & Record<K, T[]>;
  const part = (from: number) => { const url = `/api/files/${what}${at}${query({ view: scope.view, from }).replace("?", "&")}`; return read(`${url} ${JSON.stringify(scope)}`, () => ask<Said>(url, "POST", scope)); };
  const first = await part(0), rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / PAGE) - 1) }, (_, i) => part((i + 1) * PAGE)));
  return { mark: first.mark ?? "", all: [first, ...rest].flatMap((one) => one[what]) };
};
export async function readGroups(at: At, scope: Scope): Promise<Tidying> {
  const { mark, all } = await every<GroupView, "groups">("groups", at, scope);
  return { mark, groups: all };
}
// Of each of the groups, in their order.
export async function readNames(at: At, scope: Scope, groups: GroupView[]): Promise<Map<GroupView, string[]>> {
  const { all } = await every<string, "names">("names", at, scope), found = new Map<GroupView, string[]>();
  let next = 0;
  for (const group of groups) { if (group.whole) continue; found.set(group, all.slice(next, next + group.n)); next += group.n; }
  if (next !== all.length) throw new Error(GONE);
  return found;
}

// What is asked for at the same time goes together, with never more than PAGE eggs in one answer.
type Turn = { row: string; lane?: string; from: number; count: number; done: (eggs: Egg[]) => void; no: (e: Error) => void };
const turns = new Map<string, Turn[]>(); // by the address
const eggsKey = (at: At, view: string, row: string, first: number, count: number, lane?: string) => `eggs ${at} ${row.startsWith("[") ? view : ""} ${lane} ${row} ${first} ${count}`;
export const hadEggs = (at: At, view: string, row: string, first: number, count: number, lane?: string) => answers.get(eggsKey(at, view, row, first, count, lane)) as Egg[] | undefined;
// lane: of a card only what lies in that store.
export function readEggs(at: At, view: string, row: string, first: number, count: number, lane?: string): Promise<Egg[]> {
  return read(eggsKey(at, view, row, first, count, lane), () => new Promise<Egg[]>((done, no) => {
    const url = `/api/files/eggs${at}${query({ view: view === "stores" ? view : "" }).replace("?", "&")}`, waiting = turns.get(url);
    const turn: Turn = { row, lane, from: first, count: Math.min(PAGE, count), done, no };
    if (waiting) return void waiting.push(turn);
    const all = [turn];
    turns.set(url, all);
    queueMicrotask(() => {
      turns.delete(url);
      for (let i = 0; i < all.length;) {
        const some: Turn[] = [];
        for (let left = PAGE; i < all.length && all[i].count <= left; i++) { some.push(all[i]); left -= all[i].count; }
        ask<EggsView & { counts: number[] }>(`${url}${query({ rows: JSON.stringify(some.map(({ row, lane, from, count }) => [row, from, count, lane])) }).replace("?", "&")}`).then((said) => {
          const eggs = eggsIn(said);
          let next = 0;
          some.forEach(({ done }, n) => { done(eggs.slice(next, next + said.counts[n])); next += said.counts[n]; });
        }).catch((e: Error) => some.forEach(({ no }) => no(e)));
      }
    });
  }));
}

// ---- For the page

// What was loaded last stays until the next is there, so nothing goes empty in between. `lost`: told when that did not work: at once when the program does not know this look at the files any more, or with the next look at them.
const Nothing = Symbol();
export function useLoaded<T>(key: string, load: (() => Promise<T>) | null, lost: (now: boolean) => void, turn: unknown = 0): { key: string; value: T } | undefined {
  const [got, set] = useState<{ key: string; value: T | typeof Nothing }>({ key: "", value: Nothing });
  const now = useRef({ load, lost });
  useEffect(() => { now.current = { load, lost }; });
  const on = !!load;
  useEffect(() => {
    if (!on) return;
    let left = false;
    now.current.load!().then((value) => { if (!left) set({ key, value }); }, (e: Error) => { if (!left) now.current.lost(e.message === GONE); });
    return () => { left = true; };
  }, [key, on, turn]);
  return got.value === Nothing ? undefined : got as { key: string; value: T };
}

export type Head = HeadView & { turn: number };
let lists = 0; // that are on the page
// crowd: another text when something is different of the virtual cards.
export function useFiles(list: PcView[], jobs: JobView[], crowd = ""): { head: Head | null; loaded: boolean; wrong: string; again: () => void; lost: (now: boolean) => void } {
  const [head, setHead] = useState<Head | null>(null), [loaded, setLoaded] = useState(false), [wrong, setWrong] = useState(""), [turn, setTurn] = useState(0);
  const gone = useRef(0), known = useRef<Head | null>(null);
  useMemo(() => { for (const job of jobs) cards.set(job.id, job); }, [jobs]); // one that was deleted stays known for as long as its files are shown
  const pcs = useMemo(() => list.map((p) => p.id), [list]), ids = useRef(pcs);
  useEffect(() => { ids.current = pcs; });
  // What was read goes with the last list that is on the page. One that takes its place in the same moment tells its cards again.
  useEffect(() => { lists++; return () => { if (--lists) return; answers.clear(); seen.clear(); strangers.clear(); cards.clear(); }; }, []);
  useEffect(() => { for (const job of jobs) cards.set(job.id, job); }, [jobs]);
  const key = `${list.map((p) => `${p.id} ${p.online}`).join()}|${jobs.map((j) => `${j.id} ${markOf(j)} ${j.keep}`).join()}|${crowd}`;
  useEffect(() => {
    let left = false, timer: (() => void) | undefined;
    const look = async (how: "new" | "wait") => {
      try {
        const said = await ask<HeadView | { rev: string; same: true; more?: true; soon?: true }>("/api/files/head", "POST", { look: how, rev: known.current?.rev, pcs: ids.current });
        if (left) return;
        if (!("same" in said)) {
          strangers.clear();
          for (const job of said.strangers) strangers.set(job.id, job);
          setHead(known.current = { ...said, turn: 0 });
        } else if (gone.current && known.current) setHead(known.current = { ...known.current, turn: known.current.turn + 1 });
        gone.current = 0;
        setWrong("");
        if (said.more) return void (timer = pollAfter(() => void look("wait"), WAITS));
        setLoaded(true);
        timer = pollAfter(() => void look("new"), said.soon ? SOON : AGAIN);
      } catch (e) {
        if (left) return;
        setWrong((e as Error).message);
        timer = pollAfter(() => void look("new"), AGAIN);
      }
    };
    if (document.hidden) timer = pollAfter(() => void look("new"), 0); else void look("new");
    return () => { left = true; timer?.(); };
  }, [key, turn]);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  useEffect(() => { window.addEventListener("files-marked", again); return () => window.removeEventListener("files-marked", again); }, [again]);
  return { head, loaded, wrong, again, lost: useCallback((now: boolean) => { if (now && gone.current < 2) setTurn((n) => n + 1); gone.current = Math.max(gone.current, now ? 2 : 1); }, []) };
}

// Only the selected card needs an inventory. Use the same verified files and move restrictions as the file tab.
export async function cardFile(job: JobView, entry: LogEntry) {
  const view = await cardView(job);
  if (!view.kept) throw new Error(TOO_OLD);
  const failed = view.cards.find((card) => card.id === job.id)?.places.filter((place) => place.problem) ?? [];
  const mine = { ...view, kept: view.kept.filter((file) => !file.guest && file.job === job.id) }, card = cardOf(job, [entry]);
  // One that is on no PC has no card there either.
  const files = view.cards.length ? shelve(mine, () => card).files : mine.kept.map((file) => ({ ...file, ...makers(card)(file) }));
  const egg = shelfOf(job, new Map(view.spots.map((s) => [s.id, s])), files, []).eggs.find((one) => one.main === fileOf(entry.message) && one.spots.some((spot) => !spot.copy));
  if (!egg && failed.length) throw new Error(failed[0].problem);
  return egg;
}
async function cardView(job: JobView): Promise<Pick<DisksView, "kept" | "cards" | "spots">> {
  const pc = job.pc ?? (job.id.startsWith(OURS) ? HERE : ""), kept: KeptView[] = [];
  let of: FilesPage["of"];
  for (let after: string | undefined; ;) {
    const page = await paged<FilesPage | DisksView>(pc, `/api/disks/files${query({ card: job.id, after })}`, () => ask<DisksView>(at(pc, "/api/disks")));
    if (!("items" in page)) return page;
    kept.push(...page.items);
    of ??= page.of;
    if (!page.next) return { kept, cards: of?.cards ?? [], spots: of?.spots ?? [] };
    after = page.next;
  }
}
