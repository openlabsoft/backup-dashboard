import { inventory, virtualActs } from "./relay-read";
import type { VirtualPart } from "./relay-virtual";
import { digest } from "./retention";
import { remembered } from "./lines";
import { type CardFiles, countsOf, setLists, setStored, storedKey } from "./relay-eggs";
import { keptAt, ready, seen } from "./disk-files";
import { GUEST, guestsNow } from "./guests";
import { only, placesOf, STORE_PLACE } from "./places";
import { FIXED } from "./fixed";
import { QUEUED } from "./status";
import { historyMark, readActs, readHistory, shared, type Data } from "./store";
import { logOf } from "./virtual/world";

// How many there are in the tabs 백업 파일, 최근 활동 and 최근 백업 of the phone, for one PC. Missing: not known.
export type Counts = { files?: number; activity?: number; recent?: number };
const known = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;

// Only these fields may cross from a connected PC.
export const peerCounts = (all?: Counts): Counts => ({ files: known(all?.files), activity: known(all?.activity), recent: known(all?.recent) });

// The places are looked at again only when a backup, an action or what is known of a place is another one.
// all: also when some places cannot be opened, as the tab of the page tells; from: where these files lie.
let files: { mark: string; value?: number; all?: number; from?: Set<string>; work?: Promise<void> } = { mark: "" };
function countFiles(d: Data, history: string) {
  const { jobs, depots, guests, marks } = d;
  const mark = digest([history, jobs.map((job) => [job, countsOf(d, job)]), depots, guests, marks, [...seen].map(([id, { value }]) => [id, value?.kept.length, value?.problem])]);
  if (files.mark === mark) return files.work;
  const from = new Set<string>(), stored = new Set<string>();
  let lost = false, lists = new Map<string, CardFiles>();
  const work = inventory(d, { page: 1 }, undefined, (file) => {
    from.add(`${file.id} ${file.from}`);
    if (!file.other && (file.from.startsWith(STORE_PLACE) || file.from.startsWith(GUEST))) stored.add(storedKey(file.id, file.at));
  }, undefined, "all", () => { lost = true; }, (all) => { lists = all; }).then(({ count }) => count, () => undefined).then((all) => {
    if (files.mark !== mark) return;
    const value = lost ? undefined : all, marked = setStored(stored), named = setLists(lists), other = files.value !== value || marked || named;
    files = { mark, value, all, from };
    if (other) shared.changed?.();
  });
  files = { ...files, mark, work };
  return work;
}

// For the tab of the page. The clouds are looked at only once after each backup or change, and not waited for: soon says that some are still unknown.
let clouds = { history: "", at: 0 };
export async function filesHere(d: Data): Promise<{ files?: number; from: Set<string>; soon?: true }> {
  const history = await historyMark(d.jobs.map(({ id }) => id)), places = d.jobs.flatMap((job) => (job.draft ? [] : placesOf(job).filter((p) => p.drive).map((p) => ({ job, p }))));
  if (clouds.history !== history) {
    clouds = { history, at: clouds.at || Date.now() };
    for (const { job, p } of places) void readHistory(job.id).then((log) => keptAt(only(job, p), p.id, placesOf(job).length === 1, log)).catch(() => {});
    if (d.guests?.some((one) => one.set)) void guestsNow().then(() => new Promise((done) => setTimeout(done, FIXED.relayWait))).then(() => { files.mark = ""; }, () => {});
  }
  const work = countFiles(d, history);
  if (work) await Promise.race([work, new Promise((done) => setTimeout(done, FIXED.relayWait))]);
  // One that does not answer is left out in the end, as the tab does.
  const waits = Date.now() - clouds.at < FIXED.disk && places.some(({ job, p }) => ready(only(job, p)) && !seen.get(`${job.id} ${p.id}`)?.value) || files.from === undefined;
  return { files: waits ? undefined : files.all, from: files.from ?? new Set(), ...(waits && { soon: true }) };
}

// wait: a place that answers slowly is waited for a little, else what was counted last is told.
export async function localCounts(d: Data, wait = false): Promise<Counts> {
  const history = await historyMark(d.jobs.map(({ id }) => id));
  const work = countFiles(d, history);
  if (wait && work) await Promise.race([work, new Promise((done) => setTimeout(done, FIXED.relayWait))]);
  const [activity, past] = await remembered("phone counts", history, async () => {
    let past = 0;
    for (const { id } of d.jobs) past += (await readHistory(id)).filter((e) => !e.cancelled).length;
    return [(await readActs()).length, past];
  });
  const running = d.jobs.filter(({ id }) => d.state[id]?.status === "running" && d.state[id].phase !== QUEUED && !shared.runs.get(id)?.trial).length;
  return { files: files.value, activity, recent: past + running };
}

export async function virtualCounts(d: Data, part: VirtualPart): Promise<Counts> {
  const { count } = await inventory(d, { page: 1 }, part, undefined, undefined, "virtual");
  return part.world.run(() => ({
    files: count, activity: virtualActs(part).length,
    recent: part.jobs.reduce((n, job) => {
      const log = logOf(job.id), some = log?.added.filter((e) => e.cancelled).length ?? 0;
      const off = some && log ? log.slice(0, 10 + some).filter((e) => e.cancelled).length : 0; // as its first page tells
      return n + Number(job.status === "running" && !job.trying && !!job.progress) + (log?.length ?? 0) - off;
    }, 0),
  }));
}

export const together = (a: Counts, b: Counts): Counts => ({ files: sum(a.files, b.files), activity: sum(a.activity, b.activity), recent: sum(a.recent, b.recent) });
const sum = (a?: number, b?: number) => a === undefined || b === undefined ? undefined : a + b;
