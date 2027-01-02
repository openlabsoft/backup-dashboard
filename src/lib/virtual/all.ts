import { offOf } from "../plan-sums";
import { FIXED } from "../fixed";
import { numbersOf, PAGE } from "../pages";
import type { Say } from "../record-text";
import type { JobView } from "../types";
import { virtualUses } from "../virtual-id";
import { ALL, crowdOf, long, views } from "./crowd";
import { recordCards, recordCounts, recordPage } from "./found";
import { cardsAt, type Only, sift } from "./sift";
import { depotsOf } from "./stores";
import * as tested from "./tested";
import * as whole from "./whole";
import { cardsOn, freeOf, isBusy, MAKES, shown, tallyOf, w } from "./world";

// What the page asks of all virtual PCs that are shown together, at the address of a PC that there is not: /api/pc/virtual-all/api/… Every answer has the cards with it that it speaks of. hide: the PCs that are not shown.
export { ALL };
type Of = Record<string, string | undefined>;
const DAY = 86_400_000;
const names = (ids: Iterable<string>) => ({ cards: [...ids].map((id) => { const { name, type, pc } = w.jobs.get(id)!; return { id, name, type, pc }; }) });

// What stands above the list whatever is shown below: what runs, what comes next and what was done last.
export function* queue({ days, until }: Of) {
  const crowd = crowdOf(), now = Date.now(), edges = numbersOf(days, 100), plan = yield* whole.calendar("", { edges, spans: [], until: numbersOf(until, 1)[0] ?? now }, 4), done = yield* whole.past("", now - 5 * DAY, now + 1, false), drills = yield* tested.switched("", FIXED.drills);
  const { running, queued } = whole.busyOf(crowd), drafts = crowd.own.filter(({ draft }) => draft).length, total = whole.totalOf(crowd), away = crowd.away.reduce((n, { id }) => n + w.jobs.on(id), 0);
  const last = done.items.slice(0, FIXED.done);
  return { days: plan.days, total, drafts, ready: total - away - running.length - queued - crowd.own.filter((job) => job.draft && !isBusy(job)).length, busy: running.length + queued, lines: { done: last.map(({ job, entry: { at, ok, message, size, durationMs } }) => ({ job, at, ok, message, size, durationMs })), drills }, views: { ...plan.views, ...views([...last.map(({ job }) => job), ...drills]) } };
}
// Of those that run or wait the first ones, for the line that is told all the time.
export function going(most: number) {
  const crowd = crowdOf(), { running, queued } = whole.busyOf(crowd), ids = running.slice(0, most);
  if (ids.length < most && queued) for (const id of whole.queue(crowd)) { ids.push(id); if (ids.length >= most) break; }
  return { running: running.length, queued, first: ids.flatMap((id): JobView[] => { const job = shown(id); return job ? [job] : []; }) };
}

// How many cards were backed up well in the last month, and the backup that ended last of all.
function lately(hide: string) {
  const crowd = crowdOf(hide), since = Date.now() - FIXED.recent;
  let cards = 0, at = 0, end = 0;
  const later = (began: number, took: number) => { if (began + took > end) { at = began; end = began + took; } };
  const add = ({ lastSuccess, log }: JobView, many: number) => { if (lastSuccess && Date.parse(lastSuccess) > since) cards += many; const last = log.find((e) => !e.cancelled); if (last) later(Date.parse(last.at), last.durationMs); };
  for (const { model, many } of crowd.kinds) add(model.job, many);
  for (const job of [...crowd.own, ...crowd.away.flatMap(({ id }) => cardsOn(id))]) add(job, 1);
  for (const { small } of crowd.ran) if (small.n) later(small.at[small.n - 1], small.took[small.n - 1]);
  return { cards, ...(at && { last: { at: new Date(at).toISOString(), end } }) };
}
// The disks with too little room for what is still to come. short: as at a card, 2: not even for the next one.
export type Lack = { pc: string; name: string; cloud?: { s3?: { kind: string } }; temp?: true; short: 1 | 2; free: number };
const known = new WeakMap<object, Map<string, { rev: number; its: Lack[] }>>();
export function lacks(): Lack[] {
  let mine = known.get(w.jobs);
  if (!mine) known.set(w.jobs, mine = new Map());
  const all: Lack[] = [];
  for (const pc of w.pcs) {
    if (!pc.online) continue;
    const rev = w.revs.get(pc.id) ?? 0;
    let had = mine.get(pc.id);
    if (had?.rev !== rev) {
      const { by } = tallyOf(pc.id), its: Lack[] = [];
      for (const disk of pc.disks) { const one = by.get(disk.id); if (!one?.cards || !disk.total || one.busy) continue; const free = freeOf(disk, pc.id); if (free < one.stay + one.most) its.push({ pc: pc.id, name: disk.name, ...(disk.cloud && { cloud: disk.cloud }), ...(disk.id === MAKES && { temp: true }), short: free < one.most ? 2 : 1, free }); }
      mine.set(pc.id, had = { rev, its });
    }
    all.push(...had.its);
  }
  return all;
}

export async function answerAll(path: string, query: URLSearchParams, say: (query: URLSearchParams) => Promise<Say>): Promise<unknown> {
  const world = w, of = Object.fromEntries(query) as Of, { hide = "", after } = of, number = (value?: string) => numbersOf(value, 1)[0] ?? 0, from = number(of.at);
  const spans = () => { const all = numbersOf(of.spans, 200); return Array.from({ length: all.length >> 1 }, (_, i): [number, number] => [all[2 * i], all[2 * i + 1]]); };
  if (path === "/api/jobs/statistics") return long(world, whole.statistics(hide, { edges: numbersOf(of.days, 100), since: numbersOf(of.since, 100), from, take: Math.min(PAGE, number(of.take)) }));
  if (path === "/api/jobs/statistics/reasons") return long(world, whole.reasons(hide, number(of.from), number(of.to), after));
  if (path === "/api/jobs/calendar") return long(world, whole.calendar(hide, { edges: numbersOf(of.days, 500), spans: spans(), until: number(of.until), brief: of.brief === "yes", first: number(of.first) }));
  if (path === "/api/jobs/calendar/cards") return whole.calendarRows(hide, from, { spans: spans(), until: number(of.until) }, Math.min(PAGE, number(of.take) || PAGE));
  if (path === "/api/jobs/calendar/day" && of.start !== undefined) return long(world, whole.dayPart(hide, { from: number(of.from), to: number(of.to), until: number(of.until), now: number(of.now) || Date.now(), ...(of.only === "plan" && { only: "plan" }) }, of));
  if (path === "/api/jobs/calendar/day") return long(world, whole.calendarDay(hide, { from: number(of.from), to: number(of.to), until: number(of.until), now: number(of.now) || Date.now(), ...(of.only === "plan" && { only: "plan" }), after }));
  if (path === "/api/jobs/past") { const { day } = await say(query); return long(world, whole.pastDays(hide, day, after)); }
  if (path === "/api/jobs/past/day") return long(world, whole.past(hide, number(of.from), number(of.to), offOf(of.off), after, of));
  if (path === "/api/logs/page") { const words = await say(query); return long(world, recordPage(hide, of, words)); }
  if (path === "/api/logs/cards") return long(world, recordCards(hide, after));
  if (path === "/api/logs/counts") return long(world, recordCounts(hide, numbersOf(of.from, 100), numbersOf(of.old, 100)));
  if (path === "/api/drills/page") return long(world, tested.page(hide, of));
  if (path === "/api/drills/sums") return long(world, tested.sums(hide, of.card));
  if (path === "/api/drills/lines") return long(world, tested.lines(hide, from, Math.min(PAGE, number(of.take))));
  if (path === "/api/cards/sift") return long(world, sift(hide, of.typed ?? "", (of.only ?? "all") as Only));
  if (path === "/api/cards/page") return cardsAt(of.pc ?? "", of.typed ?? "", (of.only ?? "all") as Only, from);
  if (path === "/api/cards/list") { const ids = whole.idsAt(crowdOf(hide), from, PAGE); return { ids, views: views(ids) }; }
  // Which stores the cards of a PC use, for so many cards.
  if (path === "/api/cards/uses") {
    const pc = w.pcs.find(({ id }) => id === of.pc), ids = pc ? [...w.jobs.ids(pc.id)].slice(from, from + PAGE) : [], jobs = ids.map((id) => shown(id)!);
    return { uses: pc ? Object.fromEntries(depotsOf(pc).map((depot) => [depot.id, virtualUses(depot, jobs)] as const).filter(([, its]) => its.length)) : {}, ...(ids.length === PAGE && { next: from + PAGE }) };
  }
  if (path === "/api/cards/lately") return lately(hide);
  if (path === "/api/cards/names") return names(whole.idsAt(crowdOf(hide), from, PAGE));
  if (path === "/api/cards/some") return { views: views((of.ids ?? "").split(",").slice(0, PAGE)) };
  if (path === "/api/cards/queue") return long(world, queue(of));
  throw new Error("없는 PC");
}
