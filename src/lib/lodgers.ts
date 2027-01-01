import { titled } from "./depot-place";
import { guestsNow } from "./guests";
import { read } from "./store";

// Backup files in the stores of this PC whose cards are on other PCs: for each card and store only the newest. at: when the backup was made.
export type Lodger = { job: string; title: string; at?: string; cloud?: true };

export async function lodgersHere(): Promise<Lodger[]> {
  const { jobs, depots = [] } = await read(), own = new Set(jobs.map((job) => job.id)), newest = new Map<string, Lodger>();
  for (const { one, depot, look } of await guestsNow()) {
    if (own.has(one.job.id)) continue;
    const key = `${one.job.id} ${depot.id}`, at = one.made ?? one.came, before = newest.get(key);
    if (before && (before.at ?? "") >= at) continue;
    // One that was changed since is no backup any more.
    if (look) try { await look(); } catch { continue; }
    newest.set(key, { job: one.job.id, title: titled(depots, depot), at, ...(depot.drive && { cloud: true as const }) });
  }
  return [...newest.values()];
}
