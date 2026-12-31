import { pollAfter } from "./poll";
import { ask } from "./ask";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { Part, Shipment, Whole } from "@/lib/news";
import type { Copying, JobView } from "@/lib/types";
import { nameOf } from "./kinds";

type Source = "card" | "ship" | "virtual";
export type Transfer = { key: string; source: Source; id: string; pc: string; name: string; copying: Copying };
const shown = new Map<string, Transfer>();
const last = new Map<string, string>();
let rows: Transfer[] = [];
const listeners = new Set<() => void>();
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useTransfers = () => useSyncExternalStore(subscribe, () => rows);

let inDialog: ((item: Transfer) => boolean) | undefined;
export const showToast = (item: Transfer) => !inDialog?.(item);
export const activeShip = (id: string) => rows.find((item) => item.source === "ship" && item.id === id && !item.copying.ended);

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
function record(source: Source, job: Shipment | JobView, copying: Copying, initial = false, origin?: string) {
  const pc = job.pc ?? "", key = keyOf(source, pc, job.id);
  const item = { key, source, id: job.id, pc, name: origin ? `${origin}  ${nameOf(job)}` : nameOf(job), copying };
  if (!copying.ended) {
    shown.set(key, item);
    return true;
  }
  // The last outcome stays on a card. Do not replay it on page load or unrelated changes.
  const { at } = copying.ended;
  const previous = last.get(key);
  if (source !== "virtual") last.set(key, at);
  if (!shown.delete(key) && (initial || previous === at)) return false;
  if (copying.ended.good && inDialog?.(item)) return true;
  const result = { ...item, key: key + at };
  shown.set(result.key, result);
  if (copying.ended.good || copying.ended.text === "취소됨") setTimeout(() => dismiss(result), 3000);
  return true;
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

export function drawTransfer(job: JobView, copying: Copying, origin?: string) {
  if (record("virtual", job, copying, false, origin)) publish();
}
export function clearDrawnTransfers() {
  for (const item of rows) if (item.source === "virtual") {
    shown.delete(item.key);
  }
  if (shown.size !== rows.length) publish();
}
