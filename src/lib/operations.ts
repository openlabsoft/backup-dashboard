import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { FIXED } from "./fixed";
import { placesOf, STORE_PLACE, titleOf } from "./places";
import { shared } from "./store";
import type { Job } from "./types";
import { permanentName } from "./words";

// Backup files that are copied, moved, downloaded or deleted right now, whoever asked for it. Only for the phone, see relay-transfers.ts.
export type Act = "move" | "copy" | "download" | "delete";
type Fixed = { pc: string; act: Act; name?: string; from?: string; to?: string }; // pc: where it lies, empty for this one
type State = { count: number; name?: string; to?: string; share?: number; ended?: { good: boolean; text: string; at: string } }; // share: undefined when it is not known
export type Operation = Fixed & State & { id: string; began: number };

// Many files that are asked for together from the phone are one operation, though each is done by itself.
const together = new AsyncLocalStorage<boolean>();
export const asOne = <T>(work: () => T) => together.run(true, work);

export const recent = ({ ended }: Pick<Operation, "ended">) => !ended || Date.now() - Date.parse(ended.at) < FIXED.relayResult;

export class Operations {
  private readonly all = new Map<string, { fixed: Fixed; began: number; see: () => State }>();
  add(fixed: Fixed, see: () => State) {
    if (together.getStore()) return;
    this.list(); // forgets the old ones
    this.all.set(randomUUID(), { fixed, began: Date.now(), see });
  }
  list(): Operation[] {
    const found: Operation[] = [];
    for (const [id, { fixed, began, see }] of this.all) {
      const one = { id, began, ...fixed, ...see() };
      if (recent(one)) found.push(one);
      else this.all.delete(id);
    }
    return found;
  }
}

const here = new Operations();
export const operations = () => here.list();
export function follow(fixed: Fixed, see: () => State) {
  here.add(fixed, see);
  shared.changed?.();
}

// How far a deletion is. at: when it was over.
type Row = { state: string; why?: string };
export function deletion(rows: Row[], stopped: boolean | undefined, at: string | undefined): State {
  const failed = rows.filter((r) => r.state === "failed"), many = rows.length;
  return {
    count: many, ...(many > 1 && { share: rows.filter((r) => r.state !== "waits").length / many }),
    ended: at ? { good: !failed.length && !stopped, text: stopped ? "취소됨" : failed[0]?.why ?? "", at } : undefined,
  };
}

// What the page calls the place where a file lies.
export function placeTitle(job: Pick<Job, "stores" | "called" | "dest" | "drive" | "depot" | "more" | "placeId" | "placeOff"> | undefined, from: string) {
  if (!job) return;
  if (placesOf(job).some((p) => p.id === from)) return titleOf(job, from);
  const at = job.stores?.findIndex((s) => from.startsWith(`${STORE_PLACE}${s.id} `)) ?? -1;
  return at < 0 ? undefined : permanentName(job.stores![at].name) || `영구 저장소 ${at + 1}`;
}
