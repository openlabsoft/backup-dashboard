import { numbersOf, pageById, PAGE } from "../pages";
import { type Asked as Plan, offOf, type Span } from "../plan-sums";
import type { Say } from "../record-text";
import type { JobType, JobView } from "../types";
import { HERE, OURS } from "../virtual-id";
import { ALL, answerAll } from "./all";
import { crowdOf, long } from "./crowd";
import { disksAnswer } from "./disks";
import { exploreAnswer } from "./explore";
import { drillAnswer, drillMarks, drillPage, drillSums, waiting } from "./drills";
import * as lists from "./lists";
import { activity, emptyTrash, forgetPc, pressed } from "./others";
import { aboutJob, go, isOff, matchedTail } from "./run";
import { blankCard } from "./scene";
import { editDepot } from "./edit-depot";
import { sums } from "./tested";
import { bring, carried, carry, send, standing, stopBringing, storesFor } from "./stores";
import { freeOf, keep, logOf, pcOf, put, stir, w } from "./world";

// What a page asks about something virtual, at the same addresses as of real PCs and cards. It is looked at before any of the real ways, and never goes on to one: see server/virtual.ts.

type Body = Record<string, unknown>;
export type Asked = { url: string; method: string; body: Body };
const OK = { ok: true };
const NOT_CARD = "가상 백업 카드에서는 안 됨", NOT_PC = "가상 PC에서는 안 됨";

const ID = new RegExp(`^(depot-)?${OURS}[\\w-]*$`);
const isId = (value: unknown) => typeof value === "string" && ID.test(value);
const NAMED = ["id", "job", "pc", "to", "depot", "store", "card"]; // where the body of a request says what it is about
const LISTS = ["files", "listed", "items", "parts"];
// Whether it is about something virtual: wherever such an id stands, also one of something that is gone.
export function isVirtual({ url, body }: Asked): boolean {
  let whole = url;
  try { whole = decodeURIComponent(url); } catch { /* looked at as it is */ }
  if (whole.split("?")[0].split("/").some(isId)) return true;
  if (["pc", "of", "card", "jobs"].some((key) => new URLSearchParams(url.split("?")[1] ?? "").get(key)?.split(",").some(isId))) return true;
  const named = (one: unknown) => !!one && typeof one === "object" && NAMED.some((key) => isId((one as Body)[key]));
  return named(body) || (!!body && LISTS.some((key) => Array.isArray(body[key]) && (body[key] as unknown[]).some(named)));
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const cardOf = (id: string): JobView => { const job = w.jobs.get(id); if (!job) throw new Error("없는 백업"); return job; };

// say: words, times and sizes as the page writes them, for looking through the records and for the names of the days.
export async function answer({ url, method, body }: Asked, say: (query: URLSearchParams) => Promise<Say>): Promise<unknown> {
  const world = w, at = new URL(url, "http://x"), query = at.searchParams, whole = at.pathname.replace(/\/+$/, "");
  const [, there, rest] = /^\/api\/pc\/([\w-]+)(\/.*)$/.exec(whole) ?? [];
  const path = rest ?? whole;
  let pc = there ?? "";
  // The restore drills of other PCs are asked of this one.
  if (!there && path.startsWith("/api/drills/") && query.get("pc")) pc = query.get("pc")!;
  const mine = pc === HERE ? "" : pc, off = isOff(mine);

  if (path === "/api/settings/virtual/rows" && method === "POST") {
    const { kind, ...filter } = Object.fromEntries(query);
    if ((kind !== "logs" && kind !== "drills") || !Array.isArray(body.parts) || body.parts.length > PAGE) throw new Error("잘못된 요청");
    let remaining = PAGE;
    const words = kind === "logs" ? await say(query) : undefined;
    return Promise.all(body.parts.map(async ({ pc, start, take }) => {
      if (!isId(pc) || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(take) || take < 1 || (remaining -= take) < 0) throw new Error("잘못된 요청");
      const id = pc === HERE ? "" : pc;
      const wanted = { ...filter, start: String(start), take: String(take) };
      if (!words) return world.run(() => drillPage(id, wanted).items);
      return (await world.run(() => {
        if (id && !pcOf(id)) throw new Error("없는 PC");
        if (isOff(id)) throw new Error("PC와 연결이 끊김");
        return lists.recordPage(id, { ...wanted, pc: pcOf(id)?.name }, words);
      })).items;
    }));
  }
  const gone = method === "DELETE" && /^\/api\/pcs\/([\w-]+)$/.exec(path)?.[1];
  if (gone) {
    if (!pcOf(gone)) throw new Error("없는 PC");
    w.stores.forget(undefined, gone);
    for (const id of [...w.drills.waits.keys(), ...w.drills.live.keys()]) if (w.jobs.get(id)?.pc === gone) w.drills.forget(id);
    w.jobs.deletePc(gone);
    w.lines.delete(gone);
    w.pcs = w.pcs.filter((p) => p.id !== gone);
    w.tasks.looks.delete(gone); w.tasks.sights.delete(gone); w.tasks.pages.delete(gone);
    forgetPc(gone);
    stir(gone);
    return OK;
  }

  if (path === "/api/check") return body.matchTail === true ? { sub: matchedTail(cardOf(text(body.job)), body.depot) } : { message: "정상" };
  if (path.startsWith("/api/ship/")) {
    const [, what, id = text(body.id)] = /^\/api\/ship\/(\w+)(?:\/([\w-]+))?$/.exec(path) ?? [];
    if (what === "state") return { copying: w.stores.going.get(id)?.copying ?? null };
    if (what === "stop") { stopBringing(id); return OK; }
    if (what !== "copy" && what !== "move" && what !== "there") throw new Error(NOT_CARD);
    const { from, name, pc, to, depot, items } = body, job = cardOf(id);
    const one = { from: text(from), name: text(name), pc: text(pc), to: text(to), depot: text(depot), over: text(body.over) };
    if (what === "there") return standing(id, one);
    if (Array.isArray(items)) bring(job, items.map((one: Body) => text(one.name)), JSON.stringify([to, depot]), what === "move", body.overwrite === true);
    else send(id, one, what === "move");
    return OK;
  }

  const done = method === "GET" ? undefined : pressed(path, method, body);
  if (done) return done;

  // A card, or something of it. It can lie on a real PC too, as far as copies go.
  const [, id, what = ""] = /^\/api\/jobs\/([\w-]+)(\/.*)?$/.exec(path) ?? [];
  if (id && isId(id)) {
    const job = w.jobs.get(id), after = query.get("after") ?? undefined;
    if (!job) throw new Error("백업을 찾을 수 없음");
    if (id.startsWith("depot-")) throw new Error(NOT_CARD);
    if (isOff(job.pc)) throw new Error("PC와 연결이 끊김");
    if (what === "/log/page") return lists.history(job, query.get("kept") === "yes", after);
    if (what === "/log/shelf") return lists.shelf(job, query.get("place") ?? "", numbersOf(query.get("start") ?? "", 1)[0] ?? 0, numbersOf(query.get("count") ?? "", 1)[0] ?? 0);
    if (what === "/log/named") return { made: query.getAll("name").slice(0, 100).map((name) => ({ name, ...namedOf(job, name) })) };
    if (what === "/copies/page") return pageOfNames(job, query.get("store") ?? "", after);
    const said = aboutJob(id, what, method, query, body);
    go();
    return said;
  }

  // Taking a copy away that lies on a real PC, or moving a file of a card there.
  if (path === "/api/disks/move") { carry(cardOf(text(body.id)), body as Parameters<typeof carry>[1], true); return OK; }
  if (path === "/api/disks/there") return carried(cardOf(text(body.id)), body as Parameters<typeof carried>[1]);
  if (path === "/api/disks/move-many") { bring(cardOf(text(body.id)), (body.names as string[]).map(String), text(body.store), true, body.overwrite === true); return OK; }
  if (path === "/api/disks/drop" || /^\/api\/disks\/copies\//.test(path)) { if (off) throw new Error("PC와 연결이 끊김"); return disksAnswer(mine, path.slice("/api/disks/".length), query, body); }

  if (pc === ALL) {
    if (path === "/api/drills/selection" && method === "DELETE") return dropAll(body);
    return answerAll(path, query, say);
  }
  if (path.startsWith("/api/drills")) {
    const after = query.get("after") ?? undefined, card = query.get("card") ?? undefined;
    if (method === "DELETE") return dropDrills(body, mine);
    if (path === "/api/drills/page") return drillPage(mine, { ...Object.fromEntries(query), card }, after);
    if (path === "/api/drills/sums") return { ...drillSums(mine, card, after, query.get("index") === "yes"), waits: waiting(mine), ...(!after && { left: [] }) };
    if (path === "/api/drills/marks") return { cards: drillMarks((query.get("jobs") ?? "").split(",")) };
    if (off) throw new Error("PC와 연결이 끊김");
    const [, id, what] = /^\/api\/drills\/([\w-]+)\/(now|stop|remove|ready)$/.exec(path) ?? [];
    if (!id) throw new Error(NOT_PC);
    const said = drillAnswer(id, what, query, body);
    go();
    return said;
  }

  // From here on it is a virtual PC, or HERE.
  if (!isId(pc)) throw new Error(NOT_CARD);
  if (method === "GET" && pc === HERE) {
    if (path === "/api/members") return w.others.members;
    if (path === "/api/keys") return w.others.keys;
    if (path === "/api/activity") return activity(query.get("after") ?? undefined);
  }
  if (mine && !pcOf(mine)) throw new Error("없는 PC");
  if (off) throw new Error("PC와 연결이 끊김");
  if (path === "/api/jobs/trash/all" && method === "DELETE" && mine) { emptyTrash(mine); return OK; }
  const depot = /^\/api\/depots\/([\w-]+)$/.exec(path)?.[1];
  if (depot && mine && isId(depot) && (method === "PUT" || method === "DELETE")) {
    return editDepot(pcOf(mine)!, depot, method, body);
  }
  if (path === "/api/jobs" && method === "POST" && mine) {
    const made = blankCard(body.type as JobType, mine);
    put({ ...made, manual: true });
    return { id: made.id };
  }
  if (path === "/api/settings/pc") {
    const its = pcOf(mine)!;
    return { system: "가상", cpu: "가상 CPU", cores: 8, memory: { total: 32e9, free: 12e9 }, disks: its.disks.filter((d) => !d.cloud && d.total).map((d) => ({ name: d.name, total: d.total, free: freeOf(d, mine) })), addresses: [], since: new Date().toISOString(), folder: "/virtual", node: "" };
  }
  const { after, ...of } = Object.fromEntries(query) as Record<string, string | undefined>, number = (value?: string) => numbersOf(value, 1)[0] ?? 0;
  if (method === "GET") {
    if (path === "/api/logs/page") { const words = await say(query); return world.run(() => lists.recordPage(mine, of, words, after)); }
    if (path === "/api/logs/cards") return lists.recordCards(mine, after);
    if (path === "/api/logs/counts") return lists.recordCounts(mine, numbersOf(of.from, 100), numbersOf(of.old, 100));
    if (path === "/api/jobs/calendar") return lists.calendar(mine, askedFor(of, after));
    if (path === "/api/jobs/calendar/day") return lists.calendarDay(mine, number(of.from), number(of.to), number(of.until), after, of);
    if (path === "/api/jobs/statistics") return lists.statistics(mine, { rows: of.rows, edges: numbersOf(of.days, 100), since: numbersOf(of.since, 100), of: of.of, after });
    if (path === "/api/jobs/statistics/reasons") return lists.reasons(mine, number(of.from), number(of.to), of.of, after);
    if (path === "/api/jobs/past") { const { day } = await say(query); return world.run(() => lists.pastDays(mine, day, of.of, after)); }
    if (path === "/api/jobs/past/day") return lists.past(mine, number(of.from), number(of.to), offOf(of.off), of.of, after, of);
  }
  if (path.startsWith("/api/explore/")) return exploreAnswer(mine, path.slice("/api/explore/".length), body);
  const said = path.startsWith("/api/disks/") ? disksAnswer(mine, path.slice("/api/disks/".length), query, body) : undefined;
  if (said === undefined) throw new Error(NOT_PC);
  return said;
}

// Which backup of a card a copy with that name is of.
function namedOf(job: JobView, name: string) {
  const entry = logOf(job.id)?.file(name);
  if (!entry) return { key: `guest ${name}` };
  return entry.gone ? { key: `removed ${entry.at} ${name}` } : { key: `made ${entry.at} ${entry.message}`, entry };
}
function pageOfNames(job: JobView, store: string, after?: string) {
  const has = storesFor(job).find((one) => one.id === store)?.has ?? [];
  return pageById([...new Set(has)], (name) => name, after);
}
function askedFor({ days, spans, until, first, brief, rows }: Record<string, string | undefined>, after?: string): Plan {
  const of = numbersOf(spans, 200), pairs = Array.from({ length: of.length >> 1 }, (_, i): Span => [of[2 * i], of[2 * i + 1]]);
  return { rows, edges: numbersOf(days, 500), spans: pairs, until: numbersOf(until, 1)[0] ?? Date.now(), first: numbersOf(first, 1)[0], after, brief: brief === "yes" };
}
// The same of all PCs that are shown: how many go is known without looking at each.
async function dropAll({ hide, result }: Body) {
  const world = w, which = text(result), { all, results } = await long(world, sums(text(hide))), gone = which ? results[which as keyof typeof results]?.n ?? 0 : all.n;
  world.run(() => {
    const { pcs, away, none } = crowdOf(text(hide)), on = new Set([...pcs, ...away].map(({ id }) => id));
    for (const own of w.drills.by.values()) if (own.job.pc ? on.has(own.job.pc) : none) own.hide(which);
    for (const pc of on) { w.drills.hides.set(pc, new Set([...w.drills.hides.get(pc) ?? [], which])); stir(pc); }
    w.drills.rev++;
  });
  return { gone, failed: [] };
}
// Only the records: what is drilled right now goes on.
function dropDrills({ card, result }: Body, pc: string) {
  let gone = 0;
  const only = text(card), which = text(result);
  for (const own of w.drills.of(pc)) if (!only || own.job.id === only) {
    if (only) { keep(own.job.id); gone += (w.drills.by.get(own.job.id) ?? own).hide(which); } else gone += own.hide(which);
  }
  // Of all cards of a PC at once only that is written down.
  if (!only) w.drills.hides.set(pc, new Set([...w.drills.hides.get(pc) ?? [], which]));
  w.drills.rev++;
  stir(pc);
  return { gone, failed: [] };
}
