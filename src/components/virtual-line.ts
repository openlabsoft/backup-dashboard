import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { type Ahead, type Model, type News, type Part, type Rest, take, type Whole } from "@/lib/news";
import type { Rec } from "@/lib/records";
import type { Act, Copying, DepotView, Drive, JobType, JobView, PcsView, PcView, TrashView } from "@/lib/types";
import { ALL, type Ends, HERE, OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { at, callPc } from "./me";
import { drawTransfer, forgetTransfers } from "./transfers";

// Developer mode: what there is virtually, as the program tells it. It comes on the same line as what is real, but always apart from it, see server/virtual.ts. Only the administrator it belongs to is told.
// The PCs come by themselves. Of the cards, which can be a million, only those are here that something on the page shows: they come with the answers that speak of them, and are kept up to date for as long as they are held.
type Going = { job: { id: string; name: string; type: JobType; pc?: string }; copying: Copying; origin?: string };
export type Lack = { pc: string; name: string; cloud?: Pick<Drive, "s3">; temp?: true; short: 1 | 2; free: number };
type Cards = { total: number; done: number; running: number; queued: number; first: JobView[]; lacks: Lack[] };
type Extra = { phone: boolean; ends: Ends; moved: { pc: string; act: Act; rec: Rec }[]; going: Going[]; cards: Cards; others: { rev: number; members: number; keys: number; waits: number; acts: Act[] } }; // others: how many there are, and the newest of what was done
export type Virtual = { pcs: PcView[]; depots: NonNullable<News["depots"]>; cards: Cards; held: ReadonlyMap<string, JobView>; trash: TrashView[]; bosses: PcsView["bosses"] } & Pick<Extra, "phone" | "ends" | "moved" | "others">;

const NONE: Cards = { total: 0, done: 0, running: 0, queued: 0, first: [], lacks: [] };
let now: Virtual = { pcs: [], depots: {}, trash: [], bosses: [], phone: true, ends: "mixed", moved: [], cards: NONE, held: new Map(), others: { rev: 0, members: 0, keys: 0, waits: 0, acts: [] } };
const listeners = new Set<() => void>();
const set = (next: Partial<Virtual>) => { now = { ...now, ...next }; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useVirtual = () => useSyncExternalStore(subscribe, () => now);

// ---- The cards that are here

const KEEP = 3000; // cards that nothing shows any more stay for a while, up to so many
const copied = new Map<string, number | undefined>(); // of each card: another number when its copies are others
function gets(cards: Record<string, JobView | null>) {
  const held = new Map(now.held);
  for (const [id, job] of Object.entries(cards)) {
    held.delete(id);
    if (job) held.set(id, job); else { copied.delete(id); continue; }
    const { copies } = job as JobView & { copies?: number };
    if (copied.has(id) && copied.get(id) !== copies) window.dispatchEvent(new CustomEvent("copies-changed", { detail: id }));
    copied.set(id, copies);
  }
  if (held.size > KEEP) for (const id of [...held.keys()].slice(0, held.size - KEEP)) if (!holds.has(id)) { held.delete(id); copied.delete(id); }
  set({ held });
}
// Of cards that came with an answer that was not asked with askAll().
export const takeViews = (views?: Record<string, JobView>) => { if (views && Object.keys(views).length) gets(views); };
export const heldCard = (id: string) => now.held.get(id);

const holds = new Map<string, number>(); // how many show it
let send: ((text: string) => void) | undefined, telling: ReturnType<typeof setTimeout> | undefined;
const tellHolds = () => { telling ??= setTimeout(() => { telling = undefined; send?.(JSON.stringify({ holds: [...holds.keys()] })); }, 60); };
// Keeps these cards up to date while they are shown.
export function useHold(ids: string[]) {
  const key = ids.filter((id) => id.startsWith(OURS)).join();
  useEffect(() => {
    if (!key) return;
    const its = key.split(",");
    for (const id of its) holds.set(id, (holds.get(id) ?? 0) + 1);
    tellHolds();
    return () => { for (const id of its) { const n = holds.get(id)! - 1; if (n) holds.set(id, n); else holds.delete(id); } tellHolds(); };
  }, [key]);
}

// ---- All of them together

// Which virtual PCs are shown, for the program: hide has the numbers of the others. many: cards on them. done: another number when something came of them, not too often. key: the same for as long as all of it is.
export type Crowd = { hide: string; many: number; done: number; pcs: PcView[]; key: string };
const PACE = 3000; // ms between two of these numbers, as with a thousand PCs one is done all the time
let paced = 0, last = 0, waits: ReturnType<typeof setTimeout> | undefined;
const pace = () => {
  if (paced === now.cards.done) return paced;
  const left = last + PACE - Date.now();
  if (left <= 0) { last = Date.now(); paced = now.cards.done; } else waits ??= setTimeout(() => { waits = undefined; for (const tell of listeners) tell(); }, left);
  return paced;
};
const numberOf = (id: string) => Number(id.slice(OURS.length + 3));
export function useCrowd(shown: PcView[], none: boolean): Crowd | undefined {
  const done = useSyncExternalStore(subscribe, pace), { pcs, cards } = useVirtual();
  return useMemo(() => {
    if (!cards.total) return undefined;
    const on = new Set(shown.map(({ id }) => id)), mine = pcs.filter(({ id }) => on.has(id)), alone = cards.total - pcs.reduce((n, one) => n + (one.count ?? 0), 0);
    const many = mine.reduce((n, one) => n + (one.count ?? 0), 0) + (none ? alone : 0);
    if (!many) return undefined;
    const away = [...(none ? [] : [0]), ...pcs.filter(({ id }) => !on.has(id)).map(({ id }) => numberOf(id)).sort((a, b) => a - b)], parts: [number, number][] = [];
    for (const n of away) { const end = parts.at(-1); if (end && end[1] === n - 1) end[1] = n; else parts.push([n, n]); }
    const hide = parts.map(([from, to]) => (from === to ? from : `${from}-${to}`)).join();
    return { hide, many, done, pcs: mine, key: `${hide} ${many} ${done} ${mine.map(({ online }) => Number(online)).join("")}` };
  }, [shown, none, pcs, cards.total, done]);
}
// One answer for all of them. The cards it speaks of come with it.
export async function askAll<T>(url: string, { hide }: Pick<Crowd, "hide">, method = "GET", body?: object): Promise<T> {
  const whole = method === "GET" && hide ? `${url}${url.includes("?") ? "&" : "?"}hide=${hide}` : url, answer = await ask<T & { views?: Record<string, JobView> }>(at(ALL, whole), method, method === "GET" ? undefined : { ...body, hide });
  if (answer.views && Object.keys(answer.views).length) gets(answer.views);
  return answer;
}

// ---- The line

// One line to the program. again: asks for everything, as something is missing in between. say: tells the program something.
export function listen(again: () => void, say: (text: string) => void) {
  let model: Model | null = null, asked = false, first = true;
  send = say;
  if (holds.size) tellHolds();
  return (message: { virtual?: Whole | Part | Rest | Ahead; extra?: Extra; held?: Record<string, JobView | null> }) => {
    if (message.held) gets(message.held);
    if (message.extra) {
      const { phone, ends, moved, going, cards, others } = message.extra;
      set({ phone, ends, cards, ...(!cards.total && now.held.size && { held: new Map() }), ...(others.rev !== now.others.rev && { others }), ...((moved.length !== now.moved.length || moved[0]?.act.id !== now.moved[0]?.act.id) && { moved }) });
      for (const { job, copying, origin } of going) drawTransfer(job as JobView, copying, first, origin);
      forgetTransfers(new Set(going.map(({ job }) => job.id)));
      first = false;
    }
    if (!message.virtual) return;
    const got = take(model, message.virtual);
    if (!got) {
      if (!asked) again();
      asked = true;
      return;
    }
    asked = false;
    model = got.model;
    if ("ahead" in message.virtual || !model) return;
    for (const { id, name } of model.pcs) if (id) callPc(id, name);
    const pcs = model.pcs.filter(({ id }) => id);
    // What there was goes with its PCs.
    set({ pcs, depots: model.depots, trash: model.pcs.flatMap(({ id }) => model!.trash.get(id) ?? []), bosses: model.bosses, ...(!pcs.length && now.pcs.length && { held: new Map() }) });
  };
}

// The PCs and stores of the page with the virtual ones behind them, and all cards that are here.
type Told = Record<string, DepotView[]>; // the stores of each PC
export function useWith(pcs: PcView[], jobs: JobView[] | null, depots: Told): { list: PcView[]; jobs: JobView[] | null; depots: Told } {
  const more = useVirtual();
  return useMemo(() => (!jobs || (!more.held.size && !more.pcs.length) ? { list: pcs, jobs, depots } : { list: [...pcs, ...more.pcs], jobs: [...jobs, ...more.held.values()], depots: { ...depots, ...more.depots } }), [pcs, jobs, depots, more.pcs, more.held, more.depots]);
}

// The virtual members, or keys, of the page. They are asked for apart from the real ones, and only where there are any.
export function useOthers<T>(what: "members" | "keys"): T[] {
  const { others } = useVirtual(), many = others[what], { rev } = others;
  const [all, setAll] = useState<T[]>([]);
  useEffect(() => {
    if (!many) return;
    let left = false;
    ask<T[]>(at(HERE, `/api/${what}`)).then((its) => { if (!left) setAll(its); }, () => { /* gone meanwhile */ });
    return () => { left = true; };
  }, [what, many, rev]);
  return many ? all : [];
}
