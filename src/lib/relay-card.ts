import { allStores, titled } from "./depot-place";
import { formAt } from "./file-kind";
import { foundLog } from "./found-log";
import { countAt, keptOf, made, mostOf } from "./kept-log";
import { counting } from "./odd";
import { placesOf, titleOf } from "./places";
import { cleanKept, type KeptThere, withArchive } from "./relay-archive";
import { type CardFiles, cleanFile, cleanLook, countsOf, kindOf, listOf, type EggLook } from "./relay-eggs";
import { part, safe, virtualList } from "./relay-read";
import { virtualId, type VirtualPart } from "./relay-virtual";
import { readHistory, type Data } from "./store";
import type { Job, JobView, LogEntry } from "./types";
import { keptOf as filesOf } from "./virtual/world";

// All kept files of one card for the phone, place by place, as the popup of the card on the page has them. Told from its log alone.
const MOST = 100, FEW = 30; // so many eggs in one answer, and of one place
type Row = EggLook & { at: string; size?: number; fid?: string; name?: string; nth?: number }; // fid, name, nth: of the file there, when it was counted already
type Group = { id: string; name: string; kind: string; count?: number; keep: number; size: number; over?: true; pages: number; eggs: Row[]; archive?: KeptThere };
export type CardAnswer = { page: number; pages: number; total: number; data: (Row | Group)[]; stores?: Group[] }; // stores: the permanent stores of the card, apart from the places where it is saved

const id = (text: unknown): text is string => typeof text === "string" && /^[\w-]{1,100}$/.test(text);
const placeId = (text: unknown) => typeof text === "string" && /^[\w:-]{1,250}$/.test(text); // a store without a name of its own is called after its card
export function cardQuestion({ card, place, page }: Record<string, unknown>) {
  if (!id(card) || place !== undefined && !placeId(place) || typeof page !== "number" || !Number.isSafeInteger(page) || page < 1 || place === undefined && page !== 1) throw Error();
  return { card, place: place as string | undefined, page };
}

export async function cardEggs(d: Data, question: Record<string, unknown>, virtual?: VirtualPart): Promise<CardAnswer> {
  const { card, place: only, page } = cardQuestion(question), made_up = virtualId(card);
  if (made_up && !virtual || virtual?.pc && !made_up) throw Error();
  const view = made_up ? virtual!.jobs.find((j) => j.id === card) : undefined;
  const job: Job | JobView | undefined = view ?? d.jobs.find((j) => j.id === card);
  if (!job || job.draft) throw Error();
  const wide = view ?? counting(d, job);
  const places = placesOf(job).slice(0, MOST), log = view ? virtual!.world.run(() => filesOf(view)) : await foundLog(job, await readHistory(card));
  const counts = view ? places.map((p) => countAt(view, p.id)) : countsOf(d, job);
  const list = view ? virtualList(d, virtual!, view) : listOf(card);
  const few = Math.min(FEW, Math.floor(MOST / places.length));
  const stores = view ? [] : allStores(d);
  const groups = places.map((place, i) => {
    const count = counts[i] ?? null, kept = keptOf(wide, log, place.id, count);
    const entries = made(job, log, place.id).slice(0, Math.min(mostOf(wide), count ?? 0));
    const row = (entry: LogEntry): Row => {
      const file = list?.files.find((f) => !f.permanent && f.from === place.id && f.at === entry.at);
      return { at: entry.at, size: entry.size, places: [kindOf(place.drive)], tone: [formAt(job, entry, place).shape], ...(file && { fid: file.fid, name: file.name, nth: file.nth }) };
    };
    const store = stores.find((s) => s.id === place.depot?.id);
    const name = store ? titled(d.depots ?? [], store) : view && place.depot?.name || titleOf(job, place.id);
    return { id: place.id, name: safe(name, "백업 저장소"), kind: kindOf(place.drive), count: count ?? undefined, keep: job.method === "sync" ? 0 : job.keep, size: kept.sum, over: !kept.exact || undefined, entries, row };
  });
  const kept = list ? view ? inStores(list) : withArchive(d, job, inStores(list), (one) => ({ ...one, count: 0, keep: 0, size: 0, pages: 1, eggs: [] })) : undefined, some = Math.min(FEW, Math.floor(MOST / (kept?.length || 1)));
  if (only !== undefined) {
    const group = groups.find((g) => g.id === only), store = group ? undefined : kept?.find((s) => s.id === only);
    if (store) return part(store.eggs, page, some);
    if (!group) throw Error();
    const { data, ...rest } = part(group.entries, page, few);
    return { ...rest, data: data.map(group.row) };
  }
  return { page: 1, pages: 1, total: groups.length, data: groups.map(({ entries, row, over, ...info }) => {
    const { pages, data } = part(entries, 1, few);
    return { ...info, ...(over && { over: true as const }), pages, eggs: data.map(row) };
  }), ...(kept && { stores: kept.slice(0, MOST).map((store) => { const { pages, data } = part(store.eggs, 1, some); return { ...store, pages, eggs: data }; }) }) };
}
const inStores = ({ files, stores }: CardFiles): Group[] => stores.filter((s) => s.permanent).map(({ id, name, kind }) => {
  const its = files.filter((f) => f.permanent && f.store === id);
  return { id, name, kind, count: its.length, keep: 0, size: its.reduce((n, f) => n + (f.size ?? 0), 0), ...(its.some((f) => f.size === undefined) && { over: true as const }), pages: 1,
    eggs: its.flatMap(({ fid, name, at, size, kind, tone, nth }): Row[] => at ? [{ at, size, places: [kind], tone, fid, name, nth }] : []) };
});

// Only these fields may cross from a connected PC.
export function peerCard(answer: CardAnswer): CardAnswer {
  if (!Array.isArray(answer?.data)) throw Error();
  const whole = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const rows = (all: Row[]) => all.slice(0, MOST).flatMap((e): Row[] => { const look = cleanLook(e); return look ? [{ ...look, ...cleanFile(e) }] : []; });
  const group = (one: Group): Group => ({ id: String(one.id).slice(0, 250), name: safe(String(one.name), "백업 저장소"), kind: String(one.kind), count: one.count === undefined ? undefined : whole(one.count), keep: whole(one.keep), size: whole(one.size), ...(one.over === true && { over: true as const }), pages: whole(one.pages) || 1, eggs: rows(one.eggs), ...(one.archive && { archive: cleanKept(one.archive) }) });
  const data = answer.data.slice(0, MOST).flatMap((one): (Row | Group)[] => "eggs" in one ? [group(one)] : rows([one]));
  return { page: whole(answer.page) || 1, pages: whole(answer.pages) || 1, total: whole(answer.total), data, ...(Array.isArray(answer.stores) && { stores: answer.stores.slice(0, MOST).map(group) }) };
}
