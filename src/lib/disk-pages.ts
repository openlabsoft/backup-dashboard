import type { CardView, DisksView, KeptView, OtherView, PlaceView, SpotView } from "./disk-view";
import { type Page, pageInOrder, pageOf } from "./pages";
import type { LogEntry } from "./types";

// The disks in pages: first how full each one is and with how much, then what is on one of them, then the files of one card there.
type Low = 0 | 1 | 2;
type Measured = { bytes: number | null };
const sumOf = (all: Measured[]) => (all.some((one) => one.bytes === null) ? null : all.reduce((n, one) => n + one.bytes!, 0));
// Of those that can be known now. more: there are others.
const knownOf = (places: PlaceView[]) => { const seen = places.filter((p) => !p.problem || p.bytes); return { bytes: seen.length || !places.length ? sumOf(seen) : null, more: seen.length < places.length }; };

// guests: these came from another PC or lie in a permanent store in a cloud, see guests.ts. from: the PC of their card, when that is not this one.
export type Use = Omit<CardView, "places"> & { place: PlaceView & { guests?: true }; files: number; from?: string }; // files: how many can be listed
export type SpotSum = SpotView & { ours: number | null; low: Low; more: number; uses: number; others: number; temp?: number; count: number; hidden?: string }; // hidden: why the files of one of the cards cannot be listed

const keyOf = (job: string, place: string) => JSON.stringify([job, place]);
function filesBy(view: DisksView, spot?: string) {
  const many = new Map<string, number>();
  for (const k of view.kept ?? []) if (!spot || k.spot === spot) { const key = JSON.stringify([k.spot, k.job, k.place]); many.set(key, (many.get(key) ?? 0) + 1); }
  return (at: string, job: string, place: string) => many.get(JSON.stringify([at, job, place])) ?? 0;
}
// Guests have no card at a place here. They are one line for each card and store.
const lineOf = (k: KeptView) => (k.guest ? `guests ${k.depot}` : k.place);
// A file that a card here has at one of its own places already is not told again as one that was brought.
const sameRoad = (dir: string, name: string) => `${/^[a-z]:|^\\\\/i.test(dir) ? dir.toLowerCase().replaceAll("/", "\\") : dir}`.replace(/[\\/]+$/, "") + "\n" + name;
function listedIn(view: DisksView): KeptView[] {
  const kept = view.kept ?? [], guests = kept.filter((k) => k.guest);
  if (!guests.length) return kept;
  const roads = new Map(guests.map((k) => [sameRoad(k.guest!.dir, k.name), k])), at = new Map(view.cards.flatMap((card) => card.places.map((p) => [keyOf(card.id, p.id), p.at] as const)));
  const twice = new Set(kept.flatMap((k) => (k.guest ? [] : roads.get(sameRoad(k.dir ?? at.get(keyOf(k.job, k.place)) ?? "", k.name)) ?? [])));
  return twice.size ? kept.filter((k) => !twice.has(k)) : kept;
}
function guestUses(view: DisksView): Use[] {
  const here = new Set(view.cards.map(({ id }) => id));
  return [...Map.groupBy(listedIn(view).filter((k) => k.guest), (k) => JSON.stringify([k.spot, k.job, k.depot])).values()].map((its): Use => {
    const [{ spot, job, guest }] = its, { name, type, pc, title, dir } = guest!;
    return { id: job, name, type, keep: 0, sync: false, trashed: false, files: its.length, place: { id: lineOf(its[0]), spot, at: dir, bytes: sumOf(its), count: its.length, short: 0, more: 0, store: title, guests: true }, ...(!here.has(job) && { from: pc }) };
  });
}
const settling = (view: DisksView) => view.soon || view.cards.some((c) => c.places.some((p) => p.bytes === null && !p.problem));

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
  const guests = guestUses(view);
  for (const { place } of guests) {
    const sum = sums.get(place.spot);
    if (!sum) continue;
    sum.uses++;
    sum.count += place.count;
    sum.all.push(place);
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
  return { ...pageInOrder(spots, ({ id }) => id, after), all: knownOf([...view.cards.flatMap((c) => c.places), ...guests.map((g) => g.place)]), soon: settling(view) || undefined, ships: view.ships, checkedDepots: view.checkedDepots };
}

// With the account of each cloud, by the id of the cloud.
export const withAccounts = (page: DisksPage, mails: Map<string, string>): DisksPage => ({ ...page, items: page.items.map((spot) => { const about = spot.about ?? mails.get(spot.id); return about ? { ...spot, about } : spot; }) });

// What is on one disk: the cards, and after them the folders that the program works in.
export type Folder = OtherView & { name?: string }; // name: of the card it belongs to
export function usesPage(view: DisksView, spot: string, after?: string, files: Many = filesBy(view, spot)) {
  const names = new Map(view.cards.map((card) => [card.id, card.name])), order = new Map(view.cards.map((card, i) => [card.id, i])); // they are looked at all at once, so they come in any order
  const guests = guestUses(view).filter((one) => one.place.spot === spot);
  const rows: (Use | Folder)[] = [...view.cards.flatMap(({ places, ...card }) => [...places.filter((p) => p.spot === spot).map((place): Use => ({ ...card, place, files: files(spot, card.id, place.id) })), ...guests.filter((one) => one.id === card.id)]), ...guests.filter((one) => !order.has(one.id)), ...view.others.filter((o) => o.spot === spot).map((o) => ({ ...o, name: names.get(o.job) })).sort((a, b) => order.get(a.job)! - order.get(b.job)!)];
  return { ...pageInOrder(rows, (row) => ("what" in row ? keyOf(row.job, row.what) : keyOf(row.id, row.place.id)), after), soon: settling(view) || undefined };
}

// The files of one card at one place, or of all, the newest first.
// of: where the card that was asked for has them, and what the disks there are.
export const FILES_PER_PAGE = 10;
// nth: which backup of its card it is, the newest is the first. newest: of all in this list, when it is as the backup left it. key, entry: see shelves.ts, when one page of one card was asked for.
export type FileView = KeptView & { nth?: number; newest?: true; key?: string; entry?: LogEntry };
// id: as 2027-01, or nothing for those of which the day is not known.
export type MonthSum = { id: string; count: number; bytes: number | null };
// months: all there are of this card at this place, when they were asked for with `zone`, and month: of which one the files are. total: how many that month has.
export type FilesPage = Page<FileView> & { months?: MonthSum[]; month?: string; page?: number; bytes: number | null; soon?: true; of?: Pick<DisksView, "cards" | "spots"> };
export type FilesAsked = { spot?: string; card?: string; place?: string; page?: string; month?: string; zone?: string }; // zone: the time zone of the page, for its months
// all: the newest first, so a month is one stretch of it. Only its end is searched for: there can be very many.
export function monthsOf(all: (Measured & { time: number })[], zone: string): (MonthSum & { from: number })[] {
  const how = { year: "numeric", month: "2-digit" } as const;
  let form: Intl.DateTimeFormat;
  try { form = new Intl.DateTimeFormat("en-US", { ...how, timeZone: zone }); } catch { form = new Intl.DateTimeFormat("en-US", how); }
  const idOf = ({ time }: { time: number }) => { if (!time) return ""; const [month, , year] = form.formatToParts(time); return `${year.value}-${month.value}`; };
  const months: (MonthSum & { from: number })[] = [];
  for (let from = 0; from < all.length;) {
    const id = idOf(all[from]);
    let last = from, end = from + 1;
    for (let step = 1; end < all.length && idOf(all[end]) === id; step *= 2) { last = end; end = Math.min(all.length, end + step); }
    while (end - last > 1) { const middle = (last + end) >> 1; if (idOf(all[middle]) === id) last = middle; else end = middle; }
    months.push({ id, from, count: end - from, bytes: sumOf(all.slice(from, end)) });
    from = end;
  }
  return months;
}
export function filesPage(view: DisksView, { spot, card, place, page, month, zone }: FilesAsked, after?: string): FilesPage {
  const all = listedIn(view).filter((k) => (!spot || k.spot === spot) && (!card || k.job === card) && (!place || lineOf(k) === place))
    .map((file) => ({ file, bytes: file.bytes, id: JSON.stringify([file.job, file.place, file.name]), at: file.at ?? "" }))
    .map((one) => ({ ...one, time: Date.parse(one.at) || 0 })).sort((a, b) => b.time - a.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (page !== undefined && spot && card && place) {
    const months = zone ? monthsOf(all, zone) : undefined, its = months && (month === undefined ? months[0] : months.find(({ id }) => id === month)), { from, count } = its ?? { from: 0, count: months ? 0 : all.length };
    const number = Math.max(1, Math.min(Math.trunc(Number(page)) || 1, Math.ceil(count / FILES_PER_PAGE))), start = from + (number - 1) * FILES_PER_PAGE;
    const days = zone ? [...new Set((view.kept ?? []).flatMap((k) => (k.job === card && Date.parse(k.at ?? "")) || []))].sort((a, b) => b - a) : [], newest = all.find(({ file }) => !file.no);
    const items = all.slice(start, Math.min(start + FILES_PER_PAGE, from + count)).map((one): FileView => ({ ...one.file, ...(zone && one.time && { nth: days.indexOf(one.time) + 1 }), ...(one === newest && { newest: true as const }) }));
    return { items, total: count, page: number, bytes: sumOf(items), soon: view.soon || items.some((file) => file.state === "looks") || undefined, ...(months && { months: months.map(({ id, count, bytes }) => ({ id, count, bytes })), month: its?.id ?? "" }) };
  }
  const { items, ...rest } = pageOf(all, after);
  return { items: items.map(({ file }): KeptView => file), ...rest, bytes: sumOf(all.map(({ file }) => file)), soon: all.some(({ file }) => file.state === "looks") || undefined, ...(card && !after && { of: ofCard(view, card) }) };
}
function ofCard({ cards, spots }: DisksView, id: string) {
  const its = cards.filter((card) => card.id === id), used = new Set(its.flatMap((card) => card.places.map((p) => p.spot)));
  return { cards: its, spots: spots.filter((one) => used.has(one.id)) };
}
