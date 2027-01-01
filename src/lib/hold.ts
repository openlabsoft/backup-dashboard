import { countAt } from "./kept-log";
import { placesOf } from "./places";
import type { Hold, JobView } from "./types";

// What a card tells while nothing older is deleted, see odd.ts: for the page and the phone. count: how many are kept at most at one place; free: of the place that is full first; more: so many backups still fit there.
export type HoldView = Hold & { sync?: true; count?: number; keep?: number; free?: number; more?: number };
export function holdOf(job: JobView): HoldView | undefined {
  const { hold } = job;
  if (!hold) return;
  const { at, size, usual } = hold, sync = job.method === "sync", places = placesOf(job).filter((p) => !p.placeOff);
  const counts = places.map(({ id }) => countAt(job, id)).filter((n) => n !== null);
  const each = Math.max(usual, job.size ?? 0), rooms = places.flatMap(({ id }) => job.rooms?.[id] ?? []).filter((room) => room.free !== null);
  const free = rooms.sort((a, b) => a.free! - b.free!)[0]?.free ?? undefined;
  return { at, size, usual, ...(sync ? { sync } : counts.length && { count: Math.max(...counts), keep: job.keep }), ...(free !== undefined && { free, ...(!sync && each && { more: Math.floor(free / each) }) }) };
}
