import { view } from "./disk-view";
import { FIRST_PLACE, placesOf } from "./places";
import { fileOf } from "./steps";
import type { Job, JobView, LogEntry } from "./types";

// A backup that was made while the card had a single place does not say at which one it lies: only the name of its file is known. With more places since then, or another first one, what is there tells it.
export async function foundLog(job: Job | JobView, log: LogEntry[]): Promise<LogEntry[]> {
  const places = placesOf(job), bare = (e: LogEntry) => (e.ok && !e.gone && !e.names ? fileOf(e.message) : undefined);
  if (places.length < 2 || job.method === "sync" || !log.some(bare)) return log;
  const seen = await view(false, new Map([[job.id, job as JobView]])).catch(() => undefined), card = seen?.cards.find((one) => one.id === job.id);
  if (!card) return log;
  const there = new Map(places.map(({ id }) => [id, new Set<string>()]));
  for (const file of seen!.kept ?? []) if (file.job === job.id && !file.guest) there.get(file.place)?.add(file.name);
  // Of a place that cannot be looked at nothing new is known.
  const blind = new Set(card.places.filter((p) => p.problem).map((p) => p.id));
  return log.map((e) => {
    const name = bare(e);
    return name ? { ...e, names: Object.fromEntries(places.filter(({ id }) => there.get(id)!.has(name) || (blind.has(id) && id === FIRST_PLACE)).map(({ id }) => [id, name])) } : e;
  });
}
