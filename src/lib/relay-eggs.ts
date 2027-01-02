import { formAt, type Shape } from "./file-kind";
import { NOTE_MOST } from "./file-marks";
import { foundLog } from "./found-log";
import { calledAt, countAt, keptOf, made } from "./kept-log";
import { counting } from "./odd";
import { only, placesOf } from "./places";
import { isPre } from "./pre";
import { probePlace } from "./status";
import { fileOf } from "./steps";
import { eggLog, readHistory, shared, type Data } from "./store";
import type { Drive, Job, JobView, LogEntry, Look } from "./types";
import { digest } from "./retention";
import { storesFor } from "./virtual/stores";
import { keptOf as filesOf, keptSize, logOf } from "./virtual/world";

export const kindOf = (drive?: Pick<Drive, "s3">) => drive ? drive.s3?.kind ?? "google" : "folder";
export type EggLook = { places: string[]; tone: Shape[] };
type EggRow = EggLook & { at: string; size?: number; permanent?: true }; // permanent: that backup lies in a permanent store, or there as well. Missing: it does not, or that is not known

// eggKeep: how many are kept at most, 0 when only their number is told; eggSum: how big all of them are together; eggOver: it is more, as the size of an older one is not known. eggPre, filePre: how many of eggCount and of fileCount are from before a restore, see pre.ts; missing: none.
export type EggState = { eggCount?: number; eggKeep?: number; eggSum?: number; eggOver?: true; eggPre?: number; eggs?: EggRow[]; files?: FileEgg[]; fileCount?: number; filePre?: number; fileSum?: number; fileOver?: true };

// Every file by itself, as the page shows them: the same backup in two stores are two files with the same number. Without them it was not counted yet.
// kind: of the one place where it lies; nth: the number of its backup, 1 is the newest; fresh: NEW.
export type FileEgg = { fid: string; name: string; at?: string; size?: number; kind: string; tone: Shape[]; permanent?: true; nth: number; fresh?: true } & Look; // note, lock: see file-marks.ts
// from: how its place is called in the card; store: as the store is called in the lines of a card.
export type FileLine = Omit<FileEgg, "fresh"> & { from: string; store: string };
export type CardFiles = { files: FileLine[]; stores: { id: string; name: string; kind: string; permanent: boolean }[]; waits?: true }; // waits: a cloud was not looked at yet
export const MOST_FILES = 10; // in the state of a card, and of one backup
const DAY = 24 * 60 * 60 * 1000;
export const fileEgg = ({ fid, name, at, size, kind, tone, permanent, nth, note, lock }: FileLine): FileEgg => ({ fid, name, at, size, kind, tone, permanent, nth, ...(note && { note }), ...(lock && { lock }), ...(nth === 1 && at && Date.now() - Date.parse(at) < DAY && { fresh: true as const }) });
export function filesState(its?: CardFiles): EggState {
  if (!its || its.waits) return {};
  const { files } = its, pre = files.filter((one) => isPre(one.name)).length;
  return { files: files.slice(0, MOST_FILES).map(fileEgg), fileCount: files.length, ...(pre && { filePre: pre }), fileSum: files.reduce((n, one) => n + (one.size ?? 0), 0), ...(files.some((one) => one.size === undefined) && { fileOver: true as const }) };
}
// Of the cards of this PC, from when its files were last counted, see relay-counts.ts.
let listed = new Map<string, CardFiles>(), listedAs = "";
export const listOf = (job: string) => { const its = listed.get(job); return its?.waits ? undefined : its; };
export function setLists(next: Map<string, CardFiles>) {
  const as = digest([...next]), other = as !== listedAs;
  listed = next;
  listedAs = as;
  return other;
}

const KINDS = ["folder", "google", "aws", "naver", "b2", "wasabi", "r2", "azure", "onedrive", "dropbox"];
export const cleanFile = (e?: Partial<FileEgg>): Partial<FileEgg> => ({
  ...(typeof e?.fid === "string" && /^[\w-]{43}$/.test(e.fid) && { fid: e.fid }), ...(typeof e?.name === "string" && { name: e.name.slice(0, 400) }),
  ...(typeof e?.nth === "number" && Number.isSafeInteger(e.nth) && e.nth > 0 && { nth: e.nth }),
});
export const cleanMark = ({ note, lock }: Look): Look => ({ ...(typeof note === "string" && note && { note: [...note].slice(0, NOTE_MOST).join("") }), ...(lock === true && { lock }) });
function cleanEgg(e?: FileEgg): FileEgg[] {
  const { fid, name, nth } = cleanFile(e);
  if (!e || fid === undefined || name === undefined || nth === undefined || !KINDS.includes(e.kind) || !Array.isArray(e.tone)) return [];
  const at = Date.parse(e.at ?? "");
  return [{ fid, name, nth, kind: e.kind, tone: e.tone.filter(t => t === "whole" || t === "split" || t === "folder"), ...(Number.isFinite(at) && { at: new Date(at).toISOString() }),
    ...(typeof e.size === "number" && { size: e.size }), ...(e.permanent === true && { permanent: true as const }), ...(e.fresh === true && { fresh: true as const }), ...cleanMark(e) }];
}

export const cleanLook = (e?: EggRow) => !e || !Number.isFinite(Date.parse(e.at)) || !Array.isArray(e.places) || !Array.isArray(e.tone) ? undefined : {
  at: new Date(e.at).toISOString(), size: typeof e.size === "number" ? e.size : undefined,
  places: e.places.filter(p => KINDS.includes(p)),
  tone: e.tone.filter(t => t === "whole" || t === "split" || t === "folder"),
  ...(e.permanent === true && { permanent: true as const }),
};

// The backups that were found in the permanent stores of this PC when its files were last counted, see relay-counts.ts: no folder is looked at for the state of the phone.
export const storedKey = (job: string, at?: string) => `${job} ${at}`;
let stored = new Set<string>();
export function setStored(next: Set<string>) {
  const other = next.size !== stored.size || [...next].some((key) => !stored.has(key));
  stored = next;
  return other;
}
// Also of a card of a connected PC, as its files can lie in a store here.
export const withStored = (job: string, state: EggState): EggState => !state.eggs?.some((e) => stored.has(storedKey(job, e.at))) ? state
  : { ...state, eggs: state.eggs.map((e) => (stored.has(storedKey(job, e.at)) ? { ...e, permanent: true as const } : e)) };

// Only the egg fields may cross from the reporting worker into a phone card.
export const peerEggs = (state?: EggState): EggState => ({ ...peerCount(state), ...peerFiles(state) });
function peerFiles(state?: EggState): EggState {
  const whole = (n?: number): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!Array.isArray(state?.files) || !whole(state.fileCount) || !whole(state.fileSum)) return {};
  return { files: state.files.slice(0, MOST_FILES).flatMap(cleanEgg), fileCount: state.fileCount, ...(whole(state.filePre) && state.filePre && { filePre: state.filePre }), fileSum: state.fileSum, ...(state.fileOver === true && { fileOver: true as const }) };
}
function peerCount(state?: EggState): EggState {
  if (typeof state?.eggCount !== "number" || !Number.isSafeInteger(state.eggCount) || state.eggCount < 0) return {};
  const eggs = Array.isArray(state.eggs) ? state.eggs.slice(0, 5).flatMap(e => cleanLook(e) ?? []) : undefined;
  const whole = (n?: number) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
  return { eggCount: state.eggCount, eggKeep: whole(state.eggKeep), eggSum: whole(state.eggSum), eggOver: state.eggOver === true || undefined, eggPre: whole(state.eggPre) || undefined, eggs };
}

// The card uses the largest known count, not the sum of its destinations.
function eggs(job: Job, log: LogEntry[], counts: (number | null | undefined)[], sum?: Sum, virtual?: JobView): EggState {
  const known = counts.filter(n => n != null);
  if (job.draft || !known.length) return {};
  const total = { eggKeep: job.method === "sync" ? 0 : job.keep, ...(sum && { eggSum: sum.size, eggOver: sum.over, ...(sum.pre && { eggPre: sum.pre }) }) };
  const eggCount = Math.max(...known), limit = Math.min(eggCount, job.method === "sync" ? 1 : 5);
  if (!limit) return { eggCount, ...total, eggs: [] };
  const entries = virtual ? logOf(job.id)?.keptPart(eggCount, 0, limit) : made(job, log).slice(0, limit);
  if (!entries?.length) return { eggCount, ...total };
  const all = placesOf(job), copies = virtual ? storesFor(virtual) : [];
  return { eggCount, ...total, eggs: entries.map(entry => {
    const having = all.length > 1 && job.method !== "sync" ? all.filter(p => calledAt(entry, p.id)) : all;
    const places = having.map(p => kindOf(p.drive));
    const name = fileOf(entry.message);
    const its = name ? copies.filter(store => store.has?.includes(name)) : [];
    for (const store of its) places.push(kindOf(store.drive));
    const tone = [...new Set(having.map(p => formAt(job, entry, p).shape))];
    return { at: entry.at, size: entry.size, places, tone, ...(its.length > 0 && { permanent: true as const }) };
  }) };
}

export function countsOf(d: Data, job: Job) {
  const last = d.state[job.id];
  return placesOf(job).map((place, i) => {
    if (place.drive) return last?.saved?.[place.id]?.count ?? (i ? undefined : last?.count);
    const cached = shared.probes.get(job.id + " " + place.id);
    return cached?.value?.destOk && cached.place === probePlace(only(job, place)) ? cached.value.count : undefined;
  });
}

export function knownEggs(d: Data, job: Job) {
  const counts = countsOf(d, job), last = sums.get(job.id), sum = last?.of === stateOf(d, job, counts) ? last : undefined, log = eggLog(job.id, d.logs?.[job.id] ?? []);
  return withStored(job.id, { ...filesState(listOf(job.id)), ...eggs(job, sum?.names ? log.map((e) => (e.names ? e : { ...e, names: sum.names!.get(e.at) })) : log, counts, sum) });
}

// How big all kept files of a card are together, as its line on the page tells. Only the log knows that, so it is read again when a file came or went, and never in between.
type Sum = { size: number; over?: true; pre?: number; names?: Map<string, LogEntry["names"]> }; // names: where the files of older backups were found, by their time
type Counts = ReturnType<typeof countsOf>;
const sums = new Map<string, Sum & { of: string }>();
const stateOf = (d: Data, job: Job, counts: Counts) => JSON.stringify([d.logs?.[job.id]?.[0]?.at, job.method, job.keep, placesOf(job).map(({ id }, i) => [id, counts[i]])]);
// pre: at the place with the most, as eggCount is that of this place.
function together(kept: { sum: number; exact: boolean; count: number | null; pre: number }[]): Sum {
  const { pre } = kept.reduce((a, b) => ((b.count ?? -1) > (a.count ?? -1) ? b : a));
  return { size: kept.reduce((n, one) => n + one.sum, 0), ...(kept.some((one) => !one.exact) && { over: true as const }), ...(pre && { pre }) };
}
export async function readSums(d: Data) {
  const there = new Set(d.jobs.map(({ id }) => id));
  for (const id of sums.keys()) if (!there.has(id)) sums.delete(id);
  for (const job of d.jobs) {
    const counts = countsOf(d, job), of = stateOf(d, job, counts);
    if (job.draft || !counts.some((n) => n != null) || sums.get(job.id)?.of === of) continue;
    const log = await readHistory(job.id).catch(() => undefined);
    if (!log) continue;
    const found = await foundLog(job, log), names = found === log ? undefined : new Map(found.flatMap((e, i) => (e === log[i] ? [] : [[e.at, e.names] as const])));
    sums.set(job.id, { of, names, ...together(placesOf(job).map(({ id }, i) => keptOf(counting(d, job), found, id, counts[i] ?? null))) });
  }
}

export function viewEggs(job: JobView, virtual: boolean) {
  const places = placesOf(job);
  const sum = !virtual ? undefined : places.length > 1 ? together(places.map(p => keptOf(job, filesOf(job), p.id, countAt(job, p.id)))) : { size: keptSize(job) };
  return eggs(job, job.log, places.map(p => countAt(job, p.id)), sum, virtual ? job : undefined);
}
