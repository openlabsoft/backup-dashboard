import { createHash } from "node:crypto";
import { FIXED } from "./fixed";
import { type Act, type Operation, operations, recent } from "./operations";
import { farView, stateOf } from "./pcs";
import { faultText, publicId } from "./relay-pcs";
import { nameOf, safe } from "./relay-read";
import type { Data } from "./store";
import type { JobView } from "./types";
import type { World } from "./virtual/world";

// Files on their way, as the state for the phone tells of them: this PC, the connected ones and the virtual ones.
type Item = {
  id: string; pc: string; act: Act; state: "running" | "ok" | "failed"; count: number;
  name?: string; from?: string; to?: string; percent?: number; why?: string; endedAt?: string;
};
export type Transfer = { item: Item; at: number };
const FAILED = { move: "이동 실패", copy: "복사 실패", download: "내려받기 실패", delete: "삭제 실패" };

const title = (text: unknown) => typeof text === "string" && safe(text, "").replace(/\s+/g, " ").trim() || undefined;
function told(one: Operation, pc: string, id = one.id): Transfer {
  const { act, count, share, ended } = one;
  const many = Number.isSafeInteger(count) && count > 0 ? count : 1;
  return { at: ended ? Date.parse(ended.at) : one.began, item: {
    id, pc, act, state: !ended ? "running" : ended.good ? "ok" : "failed", count: many,
    name: many === 1 && one.name ? nameOf(one.name) : undefined, from: title(one.from), to: title(one.to),
    percent: ended ? ended.good ? 100 : undefined : typeof share === "number" && share >= 0 ? Math.min(100, Math.floor(share * 100)) : undefined,
    ...(ended && { endedAt: ended.at, ...(!ended.good && { why: faultText(ended.text, FAILED[act]) }) }),
  } };
}

// An older PC tells only of what stands at its cards, where the last result stays.
const atCards = (jobs: JobView[]) => jobs.flatMap(({ id, copying }): Operation[] => copying && recent(copying) ? [{
  id: [id, copying.kind, copying.file, copying.to].join(" "), began: 0, pc: "", act: copying.kind, name: copying.file,
  to: copying.to, count: copying.of, share: copying.share, ended: copying.ended,
}] : []);

// The clock of another PC can be wrong, so a result counts from when it came here.
const came = new Map<string, string>();
export function realTransfers(d: Data): Transfer[] {
  const self = d.relay!.pc, peers = d.pcs?.list ?? [];
  const ids = new Map(peers.map((p) => [p.id, publicId(p)]));
  const found = operations().map((one) => told(one, ids.get(one.pc) ?? (one.pc.startsWith("virtual-") ? one.pc : self)));
  const seen = new Set<string>();
  for (const peer of peers) {
    if (!farView(peer).online) continue;
    const known = stateOf(peer.id), pc = ids.get(peer.id)!;
    for (const one of known?.phone?.transfers ?? atCards(known?.jobs ?? [])) {
      if (!Object.hasOwn(FAILED, one.act)) continue;
      const id = createHash("sha256").update(JSON.stringify([peer.id, one.id])).digest("hex").slice(0, 32);
      let { ended } = one;
      if (ended) {
        seen.add(id);
        if (!came.has(id)) came.set(id, new Date().toISOString());
        ended = { ...ended, at: came.get(id)! };
        if (!recent({ ended })) continue;
      }
      found.push(told({ ...one, ended }, pc, id));
    }
  }
  for (const id of came.keys()) if (!seen.has(id)) came.delete(id);
  return found;
}
export const virtualTransfers = (world: World, d: Data): Transfer[] => world.stores.operations.list().map((one) =>
  told(one, one.pc || d.relay!.pc));

export function withTransfers<P extends { id: string }, S extends { pcs: P[] }>(snapshot: S, all: Transfer[]) {
  const ids = new Set(snapshot.pcs.map((p) => p.id));
  const running = ({ item }: Transfer) => Number(item.state === "running");
  const items = all.filter(({ item }) => ids.has(item.pc) && recent({ ended: item.endedAt ? { good: true, text: "", at: item.endedAt } : undefined }))
    .sort((a, b) => running(b) - running(a) || b.at - a.at).map(({ item }) => item);
  if (!items.length) return { items, state: snapshot };
  const counts = new Map<string, number>();
  if (items.length > FIXED.relayTransfers) for (const { pc } of items) counts.set(pc, (counts.get(pc) ?? 0) + 1);
  return { items, state: {
    ...snapshot, pcs: snapshot.pcs.map((p) => ({ ...p, transferCount: counts.get(p.id) })),
    transfers: { total: items.length, items: items.slice(0, FIXED.relayTransfers) },
  } };
}

// Neither how far one is nor a result that is old now is worth a write: they go along with the next one.
export type Sent = Map<string, { text: string; running: boolean }>;
export const sentOf = (items: Item[]): Sent => new Map(items.map((item) =>
  [item.id, { text: JSON.stringify({ ...item, percent: undefined }), running: item.state === "running" }]));
export const isNews = (before: Sent | undefined, now: Sent) => [...now].some(([id, { text }]) => before?.get(id)?.text !== text) ||
  [...before ?? []].some(([id, { running }]) => running && !now.has(id));
