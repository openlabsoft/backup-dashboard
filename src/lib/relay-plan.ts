import { createHash } from "node:crypto";
import { as } from "./actor";
import { RETURNED } from "./engine";
import { START } from "./limits";
import { through } from "./pcs";
import { routeFor } from "./relay-explore";
import { offline, Unavailable, upgrade } from "./relay-pcs";
import { safe } from "./relay-read";
import { virtualId } from "./relay-virtual";
import { nextTime } from "./schedule";
import { addAct, read, shared, update, type Data } from "./store";
import type { Job, JobView, RunState } from "./types";
import { planFields } from "./validate";
import { isOff } from "./virtual/run";
import { change as draw, isBusy, w, type World } from "./virtual/world";

// When a backup runs, seen and changed from the phone: read with { what: "plan", pc, card }, changed with { kind: "plan", pc, card, rev, enabled, weekdays or days, time, wait, retry, check? }.
// Looking is always possible while the phone may see the state. Changing has a switch of its own. With check it only says when the next one would be.
// rev: how it stood when the phone read it. When it is another one meanwhile nothing is saved, and the answer tells how it is now.
type Body = Record<string, unknown>;
type Plan = { enabled: boolean; weekdays?: number[]; days?: number; time: string; wait?: true; retry: number };
type Next = { next?: string; zone?: number }; // zone: minutes from UTC of the clock of its PC at that time. None: nothing runs by itself
type Told = { name: string; kind: string; virtual?: true; plan: Plan; rev: string; no?: string } & Next;
type Answer = ({ state: "ok" } & Next) | { state: "refused"; why: string; now?: Told };
export const PLAN_OFF = "폰에서 백업 일정 변경 꺼짐";
const FAILED = "처리 실패", GONE = "없는 백업", MOVED = "그사이 일정이 바뀜";

const words = (e: unknown) => (e instanceof Error && e.message && !("code" in e) ? e.message : FAILED);
// Just as the settings on the page show it.
const planOf = ({ enabled, weekdays, days, time, wait, retryMinutes }: Job): Plan => ({ enabled, ...(weekdays ? { weekdays } : { days: days || START.days }), time: time ?? START.time, ...(wait && { wait }), retry: retryMinutes || START.retryMinutes });
const markOf = ({ enabled, weekdays, days, time, wait, retryMinutes }: Job) => createHash("sha256").update(JSON.stringify([enabled, weekdays, days, time, wait, retryMinutes])).digest("base64url").slice(0, 12);
const same = (a: Job, b: Job) => JSON.stringify(planOf(a)) === JSON.stringify(planOf(b));
const whenOf = (at: number | null): Next => (at === null ? {} : { next: new Date(at).toISOString(), zone: -new Date(at).getTimezoneOffset() || 0 });
// None yet, or it is time already: then it begins in a moment.
const nextOf = (job: Job, state?: RunState): Next => { const at = nextTime(job, state); return whenOf(at === null ? null : Math.max(at, Date.now())); };

function told(job: Job, state?: RunState): Told {
  const no = job.returned ? RETURNED : job.draft ? "설정 필요" : "";
  return { name: safe(job.name, "Backup"), kind: job.type, ...(virtualId(job.id) && { virtual: true as const }), plan: planOf(job), rev: markOf(job), ...nextOf(job, state), ...(no && { no }) };
}
// The card as it would be: what is asked for goes through the same checks as the settings on the page.
function changed(old: Job, { enabled, weekdays, days, time, wait, retry }: Body): Job {
  if (typeof enabled !== "boolean" || (weekdays === undefined) === (days === undefined)) throw new Error(FAILED);
  const its = planFields({ repeat: weekdays === undefined ? "days" : "weekdays", weekdays, days, time, miss: wait === true ? "wait" : "retry", retryMinutes: retry });
  return { ...old, wait: undefined, ...its, enabled, scheduledFrom: new Date().toISOString() };
}

// What both the real and the virtual ones go through. Undefined: nothing is to be saved, for it stands so already, as when the same order comes twice.
function wanted(old: Job, state: RunState | undefined, body: Body): { answer: Answer; job?: Job } {
  const now = told(old, state);
  if (now.no) throw new Error(now.no);
  const job = changed(old, body), { next, zone } = now;
  if (same(old, job)) return { answer: { state: "ok", ...(next && { next, zone }) } };
  if (body.rev !== now.rev) return { answer: { state: "refused", why: MOVED, now } };
  return { answer: { state: "ok", ...nextOf(job, state) }, job };
}

// ---- On this PC ----

async function lookHere(card: unknown) {
  const d = await read(), job = d.jobs.find((j) => j.id === card);
  if (!job) throw new Error(GONE);
  return told(job, d.state[job.id]);
}
function put(d: Data, body: Body, save: boolean): Answer {
  const i = d.jobs.findIndex((j) => j.id === body.card), old = d.jobs[i];
  if (!old) throw new Error(GONE);
  const state = d.state[old.id], { answer, job } = wanted(old, state, body);
  if (!save || !job) return answer;
  // The one that runs goes on with the settings it began with.
  const run = shared.runs.get(old.id);
  if (run?.job && state?.status === "running") state.ran ??= run.job;
  if (old.enabled !== job.enabled) addAct(d, old, `자동 백업을 ${job.enabled ? "켜짐" : "꺼짐"}.`);
  if (!same({ ...old, enabled: job.enabled }, job)) addAct(d, old, "설정 변경 (일정)");
  d.jobs[i] = job;
  return answer;
}
async function putHere(body: Body): Promise<Answer> {
  if (body.check === true) return put(await read(), body, false);
  let answer: Answer = { state: "refused", why: FAILED };
  await update((d) => { answer = put(d, body, true); });
  return answer;
}

// ---- On a virtual PC ----

function virtualCard(id: unknown): JobView {
  const job = typeof id === "string" ? w.jobs.get(id) : undefined;
  if (!job) throw new Error(GONE);
  if (isOff(job.pc)) throw new Error(offline);
  return job;
}
// What a virtual card has of its state lies in itself.
const stateIn = (job: JobView) => job as unknown as RunState;
const lookVirtual = (card: unknown) => { const job = virtualCard(card); return { ...told(job, stateIn(job)), ...whenOf(job.enabled && job.next ? Date.parse(job.next) : null) }; };
function putVirtual(body: Body): Answer {
  const old = virtualCard(body.card), { answer, job } = wanted(old, stateIn(old), body);
  if (job && body.check !== true) {
    const { enabled, weekdays, days, time, wait, retryMinutes, scheduledFrom } = job, next = "next" in answer ? answer.next ?? null : null;
    draw(old.id, { enabled, weekdays, days, time, wait, retryMinutes, scheduledFrom, next, ...(!isBusy(old) && (old.status === "off" || old.status === "waiting") && { status: enabled ? "waiting" : "off" }) });
  }
  return answer;
}

// ---- From the phone, and from the PC that it is connected with ----

async function askPeer<T>(pc: string, body: Body): Promise<T> {
  const reply = await through(pc, "edit", "POST", "/api/jobs/phone-plan", { body }, "phone").catch(() => { throw new Unavailable(offline); });
  const { why, result } = (reply.body ?? {}) as { why?: string; result?: T };
  if (reply.status !== 200 || (why === undefined && result === undefined)) throw new Unavailable(upgrade);
  if (why !== undefined) throw new Unavailable(why);
  return result!;
}
export async function planPeer({ what, ...body }: Body) {
  try { return { result: what === "look" ? await lookHere(body.card) : await putHere(body) }; } catch (e) { return { why: words(e) }; }
}
// A virtual card can also be on the PC of the dashboard itself.
const isVirtual = (from: string | undefined, card: unknown) => !!virtualId(from) || !!virtualId(card);

export async function planRead(d: Data, { pc, card, pcs, not }: Body, world?: World) {
  if (pcs !== undefined || not !== undefined || typeof card !== "string") throw new Unavailable(FAILED);
  const { from, peer } = routeFor(d, { pc }, world);
  try {
    if (isVirtual(from, card) && !world) throw new Error(GONE);
    return { page: 1, pages: 1, total: 1, data: isVirtual(from, card) ? world!.run(() => lookVirtual(card)) : peer ? await askPeer<Told>(peer, { what: "look", card }) : await lookHere(card) };
  } catch (e) { throw new Unavailable(words(e)); }
}
export async function planFor(request: Body, name: string, world?: World): Promise<Answer> {
  try {
    const d = await read();
    if (d.notify?.phone?.plan !== true) throw new Error(PLAN_OFF);
    const { from, peer } = routeFor(d, { pc: request.pc }, world), { card, rev, enabled, weekdays, days, time, wait, retry, check } = request, body = { card, rev, enabled, weekdays, days, time, wait, retry, check };
    if (isVirtual(from, card)) { if (!world) throw new Error(GONE); return world.run(() => putVirtual(body)); }
    return await as(name, () => (peer ? askPeer<Answer>(peer, { what: "put", ...body }) : putHere(body)));
  } catch (e) { return { state: "refused", why: words(e) }; }
}
