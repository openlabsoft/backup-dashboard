import type { DisksView, KeptView, SpotView } from "./disk-view";
import { fileOf, plainName } from "./steps";
import type { LogEntry } from "./types";

// Which files belong to one backup, wherever they lie: told by the log of their card. For the page and for the program.

// key: the same for all files of one backup; entry: what the log says of it, when it says anything.
export type Made = { key: string; entry?: LogEntry };
// places: the ids of where the card saves to, in their order. sync: it is kept as one folder.
export type Card = { places: string[]; sync: boolean; log: LogEntry[] };
type Of = Pick<KeptView, "place" | "name" | "state" | "guest">;

export function makers({ places, sync, log }: Card): (file: Of) => Made {
  // Which entry of the log made it: the first one that gave it that name. A later one can name it again when nothing had changed.
  const made = new Map<string, LogEntry>();
  const removed = new Map<string, string>(); // Copies of one deleted original still count as one backup.
  for (const e of log.toReversed()) {
    if (!e.ok) continue;
    const main = fileOf(e.message), names = e.names ? Object.entries(e.names) : main ? places.map((id) => [id, main] as const) : [];
    if (e.gone) {
      const key = `removed ${e.at} ${main ?? e.message}`;
      if (main) removed.set(main, key);
      for (const [, name] of names) removed.set(name, key);
      continue;
    }
    const older = names.map(([id, name]) => made.get(`${id} ${name}`)).find(Boolean) ?? e;
    for (const [id, name] of [...names, ...names.map(([, name]) => ["", name] as const), ...(main ? [["", main] as const] : [])]) if (!made.has(`${id} ${name}`)) made.set(`${id} ${name}`, older);
  }
  return (file) => {
    if (sync && !file.state) return { key: "sync" };
    const original = places.includes(file.place), entry = made.get(`${original ? file.place : ""} ${file.name}`) ?? made.get(` ${file.name}`) ?? (original ? undefined : made.get(` ${plainName(file.name)}`)); // locked on its way into a cloud
    if (entry) return { key: `made ${entry.at} ${entry.message}`, entry };
    return { key: (!original ? removed.get(file.name) ?? removed.get(plainName(file.name)) : undefined) ?? (file.guest ? `guest ${file.name}` : `${file.place} ${file.name}`) };
  };
}

// at: where it lies; store: the name of the copy store; nth: its entry among those of the same answer.
export type Shelved = KeptView & { dir?: string; store?: string; sync?: true; key?: string; nth?: number };
export type Shelf = Shelved & { entry?: LogEntry };
// All files the page can show, the newest first. Those of a place that cannot be looked at now may be old news: they are left out, and why is told once for each card.
export function shelve(view: Pick<DisksView, "kept" | "cards">, cardOf: (id: string) => Card | undefined): { files: Shelf[]; problems: string[] } {
  const cards = new Map(view.cards.map((card) => [card.id, card])), makes = new Map<string, ReturnType<typeof makers> | undefined>();
  const files = (view.kept ?? []).flatMap((file): Shelf[] => {
    if (file.guest) return [file];
    const card = cards.get(file.job), place = card?.places.find((p) => p.id === file.place);
    if (!card || card.trashed || place?.problem) return [];
    if (!makes.has(file.job)) { const its = cardOf(file.job); makes.set(file.job, its && makers(its)); }
    const make = makes.get(file.job);
    if (!make) return [];
    return [{ ...file, dir: file.dir ?? place?.at, ...(place?.store && { store: place.store }), ...(card.sync && { sync: true as const }), ...make(file) }];
  });
  const at = new Map(files.map((file) => [file, Date.parse(file.at ?? "") || 0]));
  return {
    files: files.sort((a, b) => at.get(b)! - at.get(a)!),
    problems: [...new Set(view.cards.flatMap((card) => (card.trashed ? [] : card.places.flatMap(({ problem }) => (problem ? [`${card.name}: ${problem}`] : [])))))],
  };
}

export type ShelfPage = { rev: string; same?: true; total: number; next?: string; files: Shelved[]; entries: LogEntry[]; spots: SpotView[]; problems?: string[]; ships?: true; checkedDepots?: string[]; soon?: true };
