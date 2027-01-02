import { pollAfter } from "./poll";
import { ask } from "./ask";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { Part, Shipment, Whole } from "@/lib/news";
import type { Copying, JobView } from "@/lib/types";
import { nameOf } from "./kinds";

type Source = "card" | "ship" | "virtual" | "delete" | "many"; // many: several files that one press sent, see send-many.ts
type Going = Omit<Copying, "kind"> & { kind: Copying["kind"] | "delete" | "download" | "put" };
export type Transfer = { key: string; source: Source; id: string; pc: string; name: string; copying: Going; failed?: boolean; stop?: () => Promise<void> };
const shown = new Map<string, Transfer>();
const last = new Map<string, string>();
let rows: Transfer[] = [];
const listeners = new Set<() => void>();
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useTransfers = () => useSyncExternalStore(subscribe, () => rows);

let inDialog: ((item: Transfer) => boolean) | undefined;
export const showToast = (item: Transfer) => !inDialog?.(item);
export const activeShip = (id: string) => rows.find((item): item is Transfer & { copying: Copying } => item.source === "ship" && item.id === id && !item.copying.ended);

export function useTransferDialog(source: Source | null, id: string, pc: string, kind: Copying["kind"], file: string, ended?: string) {
  useLayoutEffect(() => {
    if (!source) return;
    const key = keyOf(source, pc, id);
    const matches = (item: Transfer) => item.key === key && item.copying.kind === kind && (!item.copying.file || item.copying.file === file);
    if (ended) {
      if (source === "ship") last.set(key, ended);
      const running = shown.get(key);
      if (shown.delete(key + ended) || (running && matches(running) && shown.delete(key))) publish();
      return;
    }
    inDialog = matches;
    publish();
    return () => {
      if (inDialog === matches) {
        inDialog = undefined;
        publish();
      }
    };
  }, [source, id, pc, kind, file, ended]);
}

// Local copies are on the card. Shipments between PCs arrive separately.
export function deleteWait(job: JobView | undefined, transfers: Transfer[]) {
  if (!job) return "";
  const current = job.copying && !job.copying.ended ? job.copying
    : transfers.find(t => t.id === job.id && t.pc === (job.pc ?? "") && !t.copying.ended)?.copying;
  return !current ? "" : current.kind === "move" ? "이동 중. 끝난 뒤 가능" : "복사 중. 끝난 뒤 가능";
}

function publish() {
  rows = Array.from(shown.values());
  for (const tell of listeners) tell();
}

export function dismiss(item: Transfer) {
  if (shown.get(item.key) === item) {
    shown.delete(item.key);
    publish();
  }
}

const keyOf = (source: Source, pc: string, id: string) => JSON.stringify([source, pc, id]);
// Of cards whose files go one after another only the whole is shown. What is told of each of them still goes to whoever waits for it.
const hushed = new Map<string, number>(), waits = new Set<(key: string, copying: Copying) => void>();
export function hush(cards: Set<string>) {
  for (const id of cards) hushed.set(id, (hushed.get(id) ?? 0) + 1);
  // What ended a moment ago can still be told again.
  return () => void setTimeout(() => { for (const id of cards) { const n = hushed.get(id)! - 1; if (n) hushed.set(id, n); else hushed.delete(id); } }, 3000);
}
// before: the end of the one before it, which the card tells until this one begins.
export function endOf(source: Source, pc: string, id: string, before: string | undefined, tell: (share: number) => void, done: (ended: NonNullable<Copying["ended"]>) => void) {
  const key = keyOf(source, pc, id), known = last.get(key);
  const look = (its: string, { share, ended }: Copying) => {
    if (its !== key) return;
    if (!ended) tell(share);
    else if (ended.at !== before && ended.at !== known) done(ended);
  };
  waits.add(look);
  return () => { waits.delete(look); };
}
function record(source: Source, job: Shipment | JobView, copying: Copying, initial = false, origin?: string) {
  const pc = job.pc ?? "", key = keyOf(source, pc, job.id);
  for (const look of waits) look(key, copying);
  if (hushed.has(job.id)) {
    if (copying.ended) last.set(key, copying.ended.at);
    return shown.delete(key);
  }
  const item = { key, source, id: job.id, pc, name: origin ? `${origin}  ${nameOf(job)}` : nameOf(job), copying };
  if (!copying.ended) {
    shown.set(key, item);
    return true;
  }
  // The last outcome stays on a card. Do not replay it on page load or unrelated changes.
  const { at } = copying.ended;
  const previous = last.get(key);
  last.set(key, at);
  if (!shown.delete(key) && (initial || previous === at)) return false;
  if (copying.ended.good && inDialog?.(item)) return true;
  conclude(item, at, copying.ended.good || copying.ended.text === "취소됨");
  return true;
}
function conclude(item: Transfer, at: string, brief: boolean) {
  const result = { ...item, key: item.key + at };
  shown.set(result.key, result);
  if (brief) setTimeout(() => dismiss(result), 3000);
}

export function drawMany(id: string, copying: Going, stop: () => Promise<void>) {
  const item: Transfer = { key: id, source: "many", id, pc: "", name: `${copying.of}개`, copying, stop };
  if (copying.ended) { shown.delete(id); conclude(item, copying.ended.at, copying.ended.good || copying.ended.text === "취소됨"); } else shown.set(id, item);
  publish();
}

// Several files that this browser downloads, see explorer/fetches.ts. name: the one that goes now; failed: how it ended stays until it is closed.
export function drawDownload(id: string, { name, stop }: { name: string; stop: () => Promise<void> }, its: Pick<Copying, "nth" | "of" | "share" | "ended">, failed = false) {
  const item: Transfer = { key: id, source: "many", id, pc: "", name: `${its.of}개`, failed, stop, copying: { kind: "download", to: its.ended ? "" : name, waiting: false, ...its } };
  if (its.ended) { shown.delete(id); conclude(item, its.ended.at, !failed); } else shown.set(id, item);
  publish();
}

// Deleting many files of one disk, see cleanups.ts. id: the disk; failed: how it ended stays until it is closed.
export function drawDeletion(id: string, { pc, pcName, title, stop }: { pc: string; pcName: string; title: string; stop?: () => Promise<void> }, its: Pick<Copying, "nth" | "of" | "share" | "ended">, failed = false) {
  const key = keyOf("delete", pc, id), item: Transfer = { key, source: "delete", id, pc, name: pcName, failed, stop, copying: { kind: "delete", to: title, waiting: false, ...its } };
  if (its.ended) { shown.delete(key); conclude(item, its.ended.at, !failed); } else shown.set(key, item);
  publish();
}
export function forgetDeletion(id: string, pc: string) {
  if (shown.delete(keyOf("delete", pc, id))) publish();
}

const arrivals = new Set<(ships: Shipment[]) => void>();

// Live progress can arrive sooner than the old poll. Keep the old cadence as
// a fallback for quiet or disconnected streams and verify the final receipt.
export function followShip(id: string, pc: string, delay: number, update: (copying: Copying | null) => void, fail?: (error: Error) => void) {
  let cancel: (() => void) | undefined, turn = 0;
  const stop = () => { turn++; cancel?.(); arrivals.delete(receive); };
  const read = async () => {
    const mine = ++turn;
    const began = Date.now();
    try {
      const { copying } = await ask<{ copying: Copying | null }>(`/api/ship/state/${id}`);
      if (mine !== turn) return;
      if (!copying || copying.ended) stop();
      update(copying);
    } catch (error) {
      if (mine !== turn) return;
      if (fail) { stop(); fail(error as Error); }
    }
    if (mine === turn) cancel = pollAfter(read, fail ? delay : Math.max(0, delay - (Date.now() - began)));
  };
  const receive = (ships: Shipment[]) => {
    if (document.hidden) return;
    const ship = ships.find((s) => s.id === id && s.pc === pc);
    if (!ship) return;
    turn++;
    cancel?.();
    if (ship.copying.ended) return void read();
    update(ship.copying);
    cancel = pollAfter(read, delay);
  };
  arrivals.add(receive);
  if (!fail) cancel = pollAfter(read, delay);
  else if (document.hidden) cancel = pollAfter(read, 0);
  else void read();
  return stop;
}

// A full snapshot once on connection. Otherwise inspect only changed cards and the short list in flight.
export function receiveTransfers(message: Whole | Part) {
  const whole = !("part" in message);
  let changed = false;
  const accept = (job: JobView) => {
    const { copying } = job;
    if (copying) changed = record("card", job, copying, whole) || changed;
    else if (!whole && shown.size) changed = shown.delete(keyOf("card", job.pc ?? "", job.id)) || changed;
  };
  if ("part" in message) {
    for (const bit of Object.values(message.jobs ?? {})) bit.set.forEach(accept);
    for (const item of shown.values()) {
      if (item.source !== "card" || item.copying.ended) continue;
      const ids = message.jobs?.[item.pc]?.ids;
      if ((ids && !ids.includes(item.id)) || (message.pcs?.ids && !message.pcs.ids.includes(item.pc))) {
        shown.delete(item.key);
        changed = true;
      }
    }
  } else if (message.jobs) {
    const before = rows;
    message.jobs.forEach(accept);
    for (const item of before) {
      if (item.source === "card" && !item.copying.ended && shown.get(item.key) === item) changed = shown.delete(item.key) || changed;
    }
  }
  if (message.ships) {
    for (const receive of arrivals) receive(message.ships);
    const ids = new Set(message.ships.map((s) => s.id));
    for (const item of shown.values()) {
      if (item.source === "ship" && !item.copying.ended && !ids.has(item.id)) changed = shown.delete(item.key) || changed;
    }
    for (const ship of message.ships) changed = record("ship", ship, ship.copying, whole) || changed;
  }
  if (changed) publish();
}

// Of virtual cards, see virtual-line.ts. first: this page has just been opened.
export function drawTransfer(job: JobView, copying: Copying, first: boolean, origin?: string) {
  if (record("virtual", job, copying, first, origin)) publish();
}
// Those that are not told of any more, as their card is gone.
export function forgetTransfers(going: Set<string>) {
  let changed = false;
  for (const item of shown.values()) if (item.source === "virtual" && !item.copying.ended && !going.has(item.id)) changed = shown.delete(item.key) || changed;
  if (changed) publish();
}
