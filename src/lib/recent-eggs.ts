import { view } from "./disk-view";
import { type Egg, eggsAt, shelfOf } from "./file-eggs";
import { list } from "./job-list";
import { placesOf } from "./places";
import type { Past } from "./plan-sums";
import { makers, shelve, type Card } from "./shelves";
import { readHistory } from "./store";
import type { JobView } from "./types";

export type RecentRow = Pick<Past, "job" | "at" | "entry" | "eggs">;

// Only the selected rows need files. Never put a card or its log into each answer.
export async function recentEggs(rows: RecentRow[]) {
  const ids = new Set(rows.filter(r => r.entry.ok).map(r => r.job));
  if (!ids.size) return;
  for (const [id, { eggs }] of await cardEggs(ids)) {
    for (const row of rows) if (row.job === id && row.entry.ok) {
      row.eggs = eggsAt(eggs, row.at);
    }
  }
}

// All files of some cards, by the card.
export async function cardEggs(ids: Set<string>, asking = false) {
  const jobs = new Map((await list()).filter(j => ids.has(j.id) && !j.draft).map(j => [j.id, j])), found = new Map<string, { job: JobView; eggs: Egg[] }>();
  if (!jobs.size) return found;
  const seen = await view(false, jobs, asking), disks = new Map(seen.spots.map(s => [s.id, s]));
  const cards = new Map<string, Card>();
  for (const job of jobs.values()) cards.set(job.id, { places: placesOf(job).map(p => p.id), sync: job.method === "sync", log: await readHistory(job.id) });
  const files = Map.groupBy(shelve(seen, id => cards.get(id)).files, f => f.job);
  for (const [id, job] of jobs) {
    const make = makers(cards.get(id)!), all = files.get(id) ?? [];
    const guests = all.filter(f => f.guest).map(file => ({ file, pc: job.pc ?? "", spot: disks.get(file.spot)!, ...make(file) }));
    found.set(id, shelfOf(job, disks, all.filter(f => !f.guest), guests));
  }
  return found;
}
