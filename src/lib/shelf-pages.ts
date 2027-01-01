import { createHash } from "node:crypto";
import { type DisksView, view } from "./disk-view";
import { PAGE } from "./pages";
import { placesOf } from "./places";
import { type Card, makers, shelve, type Shelf, type ShelfPage } from "./shelves";
import { historyMark, read, readHistory } from "./store";
import type { LogEntry } from "./types";

// The backup files in pages, each with what the log says of its backup, so that no page needs the logs. All pages of one round are of the same look at the disks: whatever is written or deleted meanwhile comes with the next round.
const KEEP = 60 * 1000; // ms after the last page of a round was asked for
type Round = { files: Shelf[]; view: Pick<DisksView, "spots" | "ships" | "checkedDepots">; problems: string[]; soon?: true };
const rounds = new Map<string, { round: Round; timer: NodeJS.Timeout }>();
function hold(rev: string, round: Round) {
  clearTimeout(rounds.get(rev)?.timer);
  rounds.set(rev, { round, timer: setTimeout(() => rounds.delete(rev), KEEP).unref() });
}

// Only what tells the files of a card apart, not its settings.
async function cards() {
  const { jobs } = await read(), found = new Map<string, Card>();
  for (const job of jobs) if (!job.draft) found.set(job.id, { places: placesOf(job).map((p) => p.id), sync: job.method === "sync", log: await readHistory(job.id) });
  return { found, mark: await historyMark(jobs.map((job) => job.id)) };
}

// mark: another one when the logs are different.
// waits: a cloud has not answered yet.
type Seen = Omit<Round, "soon"> & { mark: string; waits?: boolean };
// The places answer one after the other, each time in another order: that must not look like something new.
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
async function real(): Promise<Seen> {
  const [seen, { found, mark }] = await Promise.all([view(), cards()]), { ships } = seen, { files, problems } = shelve(seen, (id) => found.get(id));
  const nth = new Map<string, number>();
  for (const card of seen.cards) for (const place of card.places) nth.set(`${card.id} ${place.id}`, nth.size);
  const at = new Map(files.map((file) => [file, [Date.parse(file.at ?? "") || 0, nth.get(`${file.job} ${file.place}`) ?? -1] as const]));
  files.sort((a, b) => { const [on, place] = at.get(a)!, [other, there] = at.get(b)!; return other - on || there - place || byText(a.place, b.place) || byText(a.name, b.name); });
  return { files, problems, view: { spots: seen.spots.toSorted((a, b) => byText(a.id, b.id)), ships, checkedDepots: seen.checkedDepots?.toSorted() }, mark, waits: seen.cards.some((card) => !card.trashed && card.places.some((p) => p.bytes === null && !p.count && !p.problem)) };
}

// rev: the round it is one of. Without `next` a new round begins, unless nothing is different from the round `rev`. look: what there is, when it is not this PC.
export async function shelfPage(rev?: string, next?: string, look: () => Seen | Promise<Seen> = real): Promise<ShelfPage> {
  let from = 0;
  if (next !== undefined) {
    from = Number(next);
    if (!Number.isSafeInteger(from) || from < 0 || !rev || !rounds.has(rev)) throw new Error("다음 목록의 위치가 올바르지 않음");
    hold(rev, rounds.get(rev)!.round);
  } else {
    const { files, problems, view: { spots, ships, checkedDepots }, mark, waits } = await look(), soon = waits || files.some((k) => k.bytes === null) || undefined;
    // The free room changes all the time and says nothing about the files.
    const now = createHash("sha256").update(JSON.stringify([files.map((file) => ({ ...file, entry: undefined })), spots.map(({ id, name }) => [id, name]), problems, ships, checkedDepots, mark])).digest("base64url").slice(0, 22);
    if (now === rev) return { rev: now, same: true, total: files.length, files: [], entries: [], spots: [], soon };
    rev = now;
    hold(rev, { files, view: { spots, ships, checkedDepots }, problems, soon });
  }
  const { files, view: { spots, ships, checkedDepots }, problems, soon } = rounds.get(rev!)!.round, items = files.slice(from, from + PAGE);
  const entries: LogEntry[] = [], nth = new Map<LogEntry, number>();
  const told = items.map(({ entry, ...file }) => {
    if (!entry) return file;
    if (!nth.has(entry)) { nth.set(entry, entries.length); entries.push(entry); }
    return { ...file, nth: nth.get(entry)! };
  });
  const used = new Set(items.map((file) => file.spot));
  return { rev: rev!, total: files.length, ...(from + PAGE < files.length && { next: String(from + PAGE) }), files: told, entries, spots: spots.filter(({ id }) => used.has(id)), soon, ...(!from && { problems, ships, checkedDepots }) };
}

// Whose backup some copies are that lie on another PC, by their names.
export async function madeBy(id: string, names: string[]) {
  const job = (await read()).jobs.find((one) => one.id === id);
  if (!job) throw new Error("없는 백업");
  const make = makers({ places: placesOf(job).map((p) => p.id), sync: job.method === "sync", log: await readHistory(id) });
  return { made: names.slice(0, PAGE).map((name) => ({ name, ...make({ place: "", name, state: "ok", guest: {} as never }) })) };
}
