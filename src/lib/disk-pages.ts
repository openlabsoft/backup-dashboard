import type { CardView, DisksView, KeptView, OtherView, PlaceView, SpotView } from "./disk-view";
import { type Page, pageInOrder, pageOf } from "./pages";

// The disks in pages: first how full each one is and with how much, then what is on one of them, then the files of one card there.
type Low = 0 | 1 | 2;
type Measured = { bytes: number | null };
const sumOf = (all: Measured[]) => (all.some((one) => one.bytes === null) ? null : all.reduce((n, one) => n + one.bytes!, 0));
// Of those that can be known now. more: there are others.
const knownOf = (places: PlaceView[]) => { const seen = places.filter((p) => !p.problem || p.bytes); return { bytes: seen.length || !places.length ? sumOf(seen) : null, more: seen.length < places.length }; };

export type Use = Omit<CardView, "places"> & { place: PlaceView; files: number }; // files: how many can be listed
export type SpotSum = SpotView & { ours: number | null; low: Low; more: number; uses: number; others: number; temp?: number; count: number; hidden?: string }; // hidden: why the files of one of the cards cannot be listed

const keyOf = (job: string, place: string) => JSON.stringify([job, place]);
function filesBy(view: DisksView, spot?: string) {
  const many = new Map<string, number>();
  for (const k of view.kept ?? []) if (!spot || k.spot === spot) { const key = JSON.stringify([k.spot, k.job, k.place]); many.set(key, (many.get(key) ?? 0) + 1); }
  return (at: string, job: string, place: string) => many.get(JSON.stringify([at, job, place])) ?? 0;
}
const settling = (view: DisksView) => view.cards.some((c) => c.places.some((p) => p.bytes === null && !p.problem));

// all: what all backups take there; soon: something is still being measured.
export type DisksPage = Page<SpotSum> & { all: { bytes: number | null; more: boolean }; soon?: true; ships?: true; checkedDepots?: string[] };
// files: how many can be listed of a card at a place, when the files themselves are not here.
type Many = (spot: string, job: string, place: string) => number;
export function disksPage(view: DisksView, after?: string, files: Many = filesBy(view)): DisksPage {
  const sums = new Map<string, SpotSum & { all: Measured[] }>(view.spots.map((spot) => [spot.id, { ...spot, ours: 0, low: 0, more: 0, uses: 0, others: 0, count: 0, all: [] }]));
  const worst = (sum: SpotSum, { short, more }: Pick<PlaceView, "short" | "more">) => { sum.low = Math.max(sum.low, short) as Low; sum.more = Math.max(sum.more, short ? more : 0); };
  for (const card of view.cards) for (const place of card.places) {
    const sum = sums.get(place.spot);
    if (!sum) continue;
    sum.uses++;
    sum.count += place.count;
    sum.all.push(place);
    if (place.problem && !files(place.spot, card.id, place.id)) sum.hidden ??= place.problem;
    worst(sum, place);
  }
  for (const other of view.others) {
    const sum = sums.get(other.spot);
    if (!sum) continue;
    sum.others++;
    if (!sum.uses) sum.temp = (sum.temp ?? 0) + Number(other.what === "temp");
    sum.all.push(other);
    worst(sum, other);
  }
  const spots = [...sums.values()].map(({ all, ...sum }): SpotSum => ({ ...sum, ours: sumOf(all) }));
  return { ...pageInOrder(spots, ({ id }) => id, after), all: knownOf(view.cards.flatMap((c) => c.places)), soon: settling(view) || undefined, ships: view.ships, checkedDepots: view.checkedDepots };
}

// With the account of each cloud, by the id of the cloud.
export const withAccounts = (page: DisksPage, mails: Map<string, string>): DisksPage => ({ ...page, items: page.items.map((spot) => { const about = spot.about ?? mails.get(spot.id); return about ? { ...spot, about } : spot; }) });

// What is on one disk: the cards, and after them the folders that the program works in.
export type Folder = OtherView & { name?: string }; // name: of the card it belongs to
export function usesPage(view: DisksView, spot: string, after?: string, files: Many = filesBy(view, spot)) {
  const names = new Map(view.cards.map((card) => [card.id, card.name])), order = new Map(view.cards.map((card, i) => [card.id, i])); // they are looked at all at once, so they come in any order
  const rows: (Use | Folder)[] = [...view.cards.flatMap(({ places, ...card }) => places.filter((p) => p.spot === spot).map((place): Use => ({ ...card, place, files: files(spot, card.id, place.id) }))), ...view.others.filter((o) => o.spot === spot).map((o) => ({ ...o, name: names.get(o.job) })).sort((a, b) => order.get(a.job)! - order.get(b.job)!)];
  return { ...pageInOrder(rows, (row) => ("what" in row ? keyOf(row.job, row.what) : keyOf(row.id, row.place.id)), after), soon: settling(view) || undefined };
}

// The files of one card at one place, or of all, the newest first.
// of: where the card that was asked for has them, and what the disks there are.
export const FILES_PER_PAGE = 10;
export type FilesPage = Page<KeptView> & { page?: number; bytes: number | null; soon?: true; of?: Pick<DisksView, "cards" | "spots"> };
export function filesPage(view: DisksView, { spot, card, place, page }: { spot?: string; card?: string; place?: string; page?: string }, after?: string): FilesPage {
  const all = (view.kept ?? []).filter((k) => (!spot || k.spot === spot) && (!card || k.job === card) && (!place || k.place === place))
    .map((file) => ({ file, id: JSON.stringify([file.job, file.place, file.name]), at: file.at ?? "" }))
    .map((one) => ({ ...one, time: Date.parse(one.at) || 0 })).sort((a, b) => b.time - a.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (page !== undefined && spot && card && place) {
    const number = Math.max(1, Math.min(Math.trunc(Number(page)) || 1, Math.ceil(all.length / FILES_PER_PAGE)));
    const items = all.slice((number - 1) * FILES_PER_PAGE, number * FILES_PER_PAGE).map(({ file }) => file);
    return { items, total: all.length, page: number, bytes: sumOf(items), soon: items.some((file) => file.state === "looks") || undefined };
  }
  const { items, ...rest } = pageOf(all, after);
  return { items: items.map(({ file }): KeptView => file), ...rest, bytes: sumOf(all.map(({ file }) => file)), soon: all.some(({ file }) => file.state === "looks") || undefined, ...(card && !after && { of: ofCard(view, card) }) };
}
function ofCard({ cards, spots }: DisksView, id: string) {
  const its = cards.filter((card) => card.id === id), used = new Set(its.flatMap((card) => card.places.map((p) => p.spot)));
  return { cards: its, spots: spots.filter((one) => used.has(one.id)) };
}
