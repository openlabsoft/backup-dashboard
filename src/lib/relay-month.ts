import { FIXED } from "./fixed";
import { list } from "./job-list";
import { type Page, PAGE } from "./pages";
import { stateOf, through } from "./pcs";
import { type Calendar, type Counted, type Day, joinDays, type One, type Span } from "./plan-sums";
import { calendar, calendarDay } from "./plans";
import { selection, target, Unavailable, upgrade } from "./relay-pcs";
import { part, safe } from "./relay-read";
import { origin, partial } from "./relay-selection";
import { virtualId, virtualPart } from "./relay-virtual";
import { stepText } from "./steps";
import type { Data } from "./store";
import { isLate, isOverdue } from "./turns";
import type { JobView } from "./types";
import * as virtual from "./virtual/lists";
import type { World } from "./virtual/world";

// The calendar for the phone, read with { what: "month" }: the same counts as on the page. Where the days begin the phone says, as only it knows its clock and its language.
// days: that and, last, where they end; spans: the times whose expected backups are counted; until: how far the plan is looked at.
// With day: [from, to] instead, every backup of that day, the first one first.
// A connected PC is asked for what the page asks it too, so that one with an older version can answer as well.
const DAYS = 50, SPANS = 20, FAR = 11 * 366 * 24 * 60 * 60 * 1000;
type Pc = ReturnType<typeof selection>[number];
type Asked = { edges: number[]; spans: Span[]; until: number };
type State = One["state"] | "late";

const isTime = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n);
const isSpan = (one: unknown): one is Span => Array.isArray(one) && one.length === 2 && one.every(isTime) && one[0] < one[1];
function untilOf(until: unknown) {
  if (!isTime(until) || until > Date.now() + FAR) throw Error();
  return until;
}
function askedOf({ days, spans, until }: Record<string, unknown>): Asked {
  if (!Array.isArray(days) || days.length < 2 || days.length > DAYS || !days.every(isTime) || days.some((at, i) => i > 0 && at <= days[i - 1]) ||
    !Array.isArray(spans) || spans.length > SPANS || !spans.every(isSpan)) throw Error();
  return { edges: days, spans, until: untilOf(until) };
}

async function askPeer<T>(peer: string, url: string, query: Record<string, string>): Promise<T> {
  const { status, body } = await through(peer, "view", "GET", `${url}?${new URLSearchParams(query)}`, undefined);
  if (status !== 200) throw new Unavailable(upgrade);
  return body as T;
}
// What one PC says. The dashboard's own one has virtual cards beside the real ones.
async function sidesOn<T>(d: Data, pc: Pc, world: World | undefined, far: (peer: string) => Promise<T>, own: () => Promise<T>, made: (pc: string, jobs: JobView[]) => T | Promise<T>): Promise<T[]> {
  const its = (id: string) => world!.run(() => made(id, virtualPart(world!, id).jobs));
  if (virtualId(pc.id)) return [await its(pc.id)];
  const peer = target(d, pc.id);
  if (peer) return [await far(peer)];
  return [await own(), ...(world ? [await its("")] : [])];
}
async function cardsOf(d: Data, pc: Pc, world?: World): Promise<JobView[]> {
  const its = (id: string) => virtualPart(world!, id).jobs;
  if (virtualId(pc.id)) return its(pc.id);
  const peer = target(d, pc.id);
  return peer ? stateOf(peer)?.jobs ?? [] : [...await list(d), ...(world ? its("") : [])];
}
// One that does not answer is told as one that is cut, and does not keep the others from being shown.
async function fromEach<T>(pcs: Pc[], read: (pc: Pc) => Promise<T>) {
  const wrong: unknown[] = [];
  const all = await Promise.all(pcs.map(async (pc) => {
    if (!pc.connected) return { pc };
    try { return { pc, its: await read(pc) }; } catch (e) { wrong.push(e); return { pc: { ...pc, connected: false } }; }
  }));
  const told = all.flatMap((one) => ("its" in one ? [{ pc: one.pc, its: one.its as T }] : []));
  if (!told.length && wrong.length) throw wrong.find((e) => e instanceof Unavailable) ?? wrong[0];
  return { told, cut: partial(all.map(({ pc }) => pc)) };
}

// How a day stands, without what is 0. late: those of `next` whose time is over and that have not begun.
function countsOf({ ok, failed, running, queued, next }: Day, overdue: number) {
  const late = Math.min(overdue, next ?? 0), planned = (next ?? 0) - late;
  return { ...(ok && { ok }), ...(failed && { failed }), ...(running && { running }), ...(queued && { queued }), ...(planned && { next: planned }), ...(late && { late }) };
}
async function days(d: Data, pcs: Pc[], asked: Asked, world?: World) {
  const { edges, spans, until } = asked, now = Date.now(), question = { ...asked, rows: "none", brief: true };
  const { told, cut } = await fromEach(pcs, async (pc) => {
    const sides = await sidesOn<Calendar>(d, pc, world, (peer) => askPeer(peer, "/api/jobs/calendar", { days: edges.join(), spans: spans.flat().join(), until: String(until), brief: "yes", rows: "none" }),
      () => calendar(question), (id, jobs) => virtual.calendar(id, question, jobs));
    return { sides, overdue: (await cardsOf(d, pc, world)).filter((job) => isOverdue(job, now)).length };
  });
  const sides = told.flatMap(({ its }) => its.sides), overdue = told.reduce((n, { its }) => n + its.overdue, 0);
  return { page: 1, pages: 1, total: 0, ...cut, data: {
    days: edges.slice(1).map((end, i) => countsOf(joinDays(sides.map((one) => one.days[i])), edges[i] <= now && now < end ? overdue : 0)),
    sums: spans.map((_, i) => sides.reduce<Counted>((sum, { sums }) => ({ done: sum.done + sums[i].done, left: sum.left + sums[i].left }), { done: 0, left: 0 })),
  } };
}

// took: how long it was, or for one that is to come how long the last one was.
function rowOf({ id, at, state: was, entry }: One, job: JobView, now: number) {
  const time = Date.parse(at), late = was === "next" && isLate({ job, at: time, state: was }, now), state: State = late ? "late" : was;
  const begun = was === "running" && job.progress?.began, took = entry ? entry.durationMs : was === "running" ? undefined : job.durationMs;
  const error = entry && !entry.ok ? (entry.step ? stepText(entry) + "에서 멈춤 " : "") + entry.message : undefined;
  return { id, card: job.id, name: safe(job.name, "Backup"), kind: job.type, state, at: late ? new Date(job.next!).toISOString() : begun ? new Date(begun).toISOString() : at,
    ...(took && { took }), ...(typeof entry?.size === "number" && { size: entry.size }), ...(error !== undefined && { error: safe(error, "백업 실패") }), ...(virtualId(job.id) && { virtual: true }) };
}
async function dayList(d: Data, pcs: Pc[], [from, to]: Span, until: number, page: number, world?: World) {
  const now = Date.now(), most = page * PAGE;
  // Of each the first ones, as many as can be on this page and those before it.
  const first = async (read: (after?: string) => Promise<Page<One>> | Page<One>) => {
    const answer = await read(), items = [...answer.items];
    for (let { next } = answer; next && items.length < most;) { const more = await read(next); items.push(...more.items); next = more.next; }
    return { items, total: answer.total };
  };
  const { told, cut } = await fromEach(pcs, async (pc) => {
    const sides = await sidesOn(d, pc, world, async (peer) => first((after) => askPeer<Page<One>>(peer, "/api/jobs/calendar/day", { from: String(from), to: String(to), until: String(until), ...(after && { after }) })),
      async () => first((after) => calendarDay(from, to, until, after)), (id, jobs) => first((after) => world!.run(() => virtual.calendarDay(id, from, to, until, after, undefined, jobs))));
    const cards = new Map((await cardsOf(d, pc, world)).map((job) => [job.id, job]));
    const rows = sides.flatMap(({ items }) => items).flatMap((one) => { const job = cards.get(one.job); return job ? [{ when: Date.parse(one.at), row: { ...rowOf(one, job, now), ...origin(pc) } }] : []; });
    return { total: sides.reduce((n, one) => n + one.total, 0), rows };
  });
  const rows = told.flatMap(({ its }) => its.rows).sort((a, b) => a.when - b.when).map(({ row }) => row), total = told.reduce((n, { its }) => n + its.total, 0);
  return { ...part(rows, page, PAGE), total, pages: Math.max(1, Math.ceil(total / PAGE)), ...cut };
}

export async function monthRead(d: Data, request: Record<string, unknown>, world?: World) {
  const pcs = selection(d, request, world);
  if (request.day === undefined) return days(d, pcs, askedOf(request), world);
  const { day, page } = request;
  if (!isSpan(day) || day[1] - day[0] > 2 * FIXED.relayDay || !isTime(page) || page < 1) throw Error();
  return dayList(d, pcs, day, untilOf(request.until), page, world);
}
