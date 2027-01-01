import { PAGE, pageInOrder } from "../lib/pages";
import type { McpServer } from "@modelcontextprotocol/server";
import { AsyncLocalStorage } from "node:async_hooks";
import * as z from "zod";
import { noticeLanguage } from "../lib/notify";
import { speaker } from "../lib/notify-words";
import { stepEntry, steps } from "../lib/steps";
import { read } from "../lib/store";
import type { DrillRecord, JobView, LogEntry } from "../lib/types";
import { type Ends } from "../lib/virtual-id";
import { CARDS, type Trouble } from "../lib/virtual-scene";
import { drillAnswer } from "../lib/virtual/drills";
import { go, run as begin, setEnds } from "../lib/virtual/run";
import { freeOf, isBusy, logOf, pcOf, shownOn, w } from "../lib/virtual/world";
import { emptyWorld, makeScene, mayOwn, worldFor } from "./virtual";

// Developer mode over MCP: the virtual world of the administrator whose key it is, the same that the pages of that administrator show, see virtual.ts. There is no way from here to a real backup, or to switching developer mode on.

// Whose key it is, while a request is answered: only that of an administrator, who alone has developer mode.
const asking = new AsyncLocalStorage<string | undefined>();
export const forOwner = <T>(admin: string | undefined, work: () => T): T => asking.run(admin, work);
export const mayVirtual = () => mayOwn(asking.getStore());

type Input = Record<string, unknown>;
// The continuation of a run must not start it again.
const started = new WeakMap<typeof w.jobs, { id: string; name: string }[]>();
const DRILLS = 10;
const TROUBLE: Record<string, Trouble> = { low_space: "full", cloud_disconnected: "cloud", old_version: "old", overdue: "late" };

const all = () => ["", ...w.pcs.map(({ id }) => id)].flatMap(shownOn); // as on the page
function find(wanted: unknown, tr: (text: string) => string): JobView {
  const name = String(wanted).trim().normalize("NFC").toLowerCase(), list = all();
  const found = list.filter((j) => j.id === wanted), named = found.length ? found : list.filter((j) => [j.name, tr(j.name)].some((one) => one.normalize("NFC").toLowerCase() === name));
  if (named.length !== 1) throw new Error(named.length ? "같은 이름의 가상 백업이 여러 개. 번호(id) 필요" : "그런 가상 백업 없음");
  return named[0];
}

const run = (e: LogEntry) => ({ at: e.at, result: e.cancelled ? "cancelled" : e.ok ? "succeeded" : "failed", message: e.message, ...(e.step && { stoppedAt: e.step }), bytes: e.size, durationMs: e.durationMs, ...(e.gone && { deleted: true }) });
const drill = (r: Pick<DrillRecord, "at" | "message" | "durationMs"> & { result: string }) => ({ at: r.at, result: r.result, ...(r.message && { message: r.message }), durationMs: r.durationMs });
const brief = (j: JobView) => ({
  id: j.id, name: j.name, pc: pcOf(j.pc)?.name, kind: j.type, status: j.status, ...(j.detail && { detail: j.detail }), lastSuccess: j.lastSuccess, kept: j.count, bytes: j.size,
  ...(j.progress && { runningStep: stepEntry(steps(j), j.progress.step).step }), ...(j.drilling ? { drill: "running", drillPercent: Math.floor(j.drilling.share * 100) } : j.drilled ? { lastDrill: drill(j.drilled) } : {}),
});
const states = (list: JobView[]) => ({ backups: list.length, busy: list.filter(isBusy).length, ok: list.filter((j) => j.status === "ok").length, failed: list.filter((j) => ["failed", "disconnected", "space"].includes(j.status)).length });

function results(input: Input, tr: (text: string) => string) {
  if (input.backup !== undefined) {
    const job = find(input.backup, tr), log = logOf(job.id), own = w.drills.ownOf(job.id), drills = own ? [...own.shown()].slice(0, DRILLS).map((n) => drill(own.at(n))) : [];
    return { backup: brief(job), runs: log?.length ?? 0, latest: (log?.latest(Number(input.limit)) ?? []).map(run), ...(job.pc && pcOf(job.pc)?.online && { drillWaits: w.drills.waits.has(job.id), drills }) };
  }
  if (typeof input.startedAfter === "string") {
    const page = pageInOrder(started.get(w.jobs) ?? [], (j) => j.id, input.startedAfter);
    if (page.again) throw new Error("다음 목록의 위치가 올바르지 않음");
    return { started: page.items, nextStarted: page.next };
  }
  const list = all(), reasons = new Map<string, number>();
  // Either list may finish first. Do not send its first page again.
  const [pc, card] = typeof input.after === "string" ? JSON.parse(input.after) as (string | null)[] : [];
  const empty = { items: [], next: undefined, again: undefined };
  const pcs = pc === null ? empty : pageInOrder(w.pcs, (p) => p.id, pc);
  const cards = card === null ? empty : pageInOrder(list, (j) => j.id, card);
  for (const { id } of list) logOf(id)?.reasons(-Infinity, Infinity, ({ message }, times) => reasons.set(message, (reasons.get(message) ?? 0) + times));
  return {
    total: states(list), resultsChosen: w.ends,
    pcs: pcs.items.map((pc) => ({ name: pc.name, connected: pc.online, ...(pc.behind > 0 && { versionsBehind: pc.behind }), ...(pc.online && { disks: pc.disks.map((d) => ({ name: d.name, total: d.total || null, free: Math.round(freeOf(d, pc.id)) })) }) })),
    backups: cards.items.map(brief), ...((pcs.next || cards.next) && { next: JSON.stringify([pcs.next, cards.next]) }), ...((cards.again || pcs.again) && { again: true }),
    ...(list.length > PAGE && { notShown: list.length - cards.items.length }),
    failures: [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([reason, times]) => ({ reason, times })),
  };
}

async function order(what: string, input: Input, tr: (text: string) => string): Promise<object> {
  const owner = await worldFor(asking.getStore() ?? ""), { world } = owner;
  if (what === "make") {
    world.run(() => setEnds(input.results as Ends));
    await makeScene(owner, { pcs: Number(input.pcs), cards: CARDS, runs: Number(input.runs), files: Number(input.files), drills: !!input.drills, troubles: (input.problems as string[]).map((one) => TROUBLE[one]).filter((one, i, list) => list.indexOf(one) === i) });
    return world.run(() => ({ made: { pcs: w.pcs.length, ...states(all()) }, backups: all().map(({ id, name, status }) => ({ id, name, status })) }));
  }
  return world.run(() => {
    if (what === "results") return results(input, tr);
    if (what === "clear") {
      const cleared = { pcs: w.pcs.length, backups: w.jobs.size };
      emptyWorld(owner);
      return { cleared };
    }
    if (what === "drill") {
      const job = find(input.backup, tr), stop = input.action === "stop";
      if (stop && !job.drilling && !w.drills.waits.has(job.id)) throw new Error("테스트 중이 아님");
      drillAnswer(job.id, stop ? "stop" : "now", new URLSearchParams());
      go();
      return { [stop ? "stopped" : "started"]: "restore drill", backup: { id: job.id, name: job.name } };
    }
    const list = input.backup === undefined ? all().filter((j) => !isBusy(j) && pcOf(j.pc)?.online !== false) : [find(input.backup, tr)];
    if (!list.length) throw new Error("시작할 가상 백업 없음");
    if (isBusy(list[0])) throw new Error("이미 백업 중이거나 차례를 기다리는 중");
    if (pcOf(list[0].pc)?.online === false) throw new Error("PC와 연결이 끊김");
    if (input.results) setEnds(input.results as Ends);
    for (const job of list) begin(job.id, false);
    const rows = list.map(({ id, name }) => ({ id, name }));
    if (rows.length > PAGE) started.set(w.jobs, rows);
    return { started: rows.slice(0, PAGE), ...(rows.length > PAGE && { nextStarted: rows[PAGE - 1].id }) };
  });
}

const SAYS = new Set(["detail", "message", "stoppedAt", "runningStep", "reason"]);
const inWords = (say: (text: string) => string, value: unknown): unknown =>
  Array.isArray(value) ? value.map((one) => inWords(say, one))
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, SAYS.has(key) && typeof one === "string" ? say(one) : inWords(say, one)]))
      : value;

const ENDS = z.enum(["mixed", "ok", "failed"]);
const which = z.string().max(200).describe("Name or id of a virtual backup, as in virtual_results. Never one from list_backups");

export function addVirtual(server: McpServer) {
  const tool = <S extends z.ZodObject>(what: string, about: string, inputSchema: S, readOnlyHint = false) =>
    server.registerTool(`virtual_${what}`, { description: `Developer mode, only virtual, nothing real: ${about}`, inputSchema, annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false } }, (async (input: z.infer<S>) => {
      const say = await speaker(noticeLanguage((await read()).notify));
      try {
        return { content: [{ type: "text" as const, text: JSON.stringify({ virtual: true, note: say("가상 자료. 실제 백업 아님"), ...inWords(say, await order(what, input, say)) as object }, null, 1) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text" as const, text: `${say("가상 자료. 실제 백업 아님")}: ${say((e as Error).message)}` }] };
      }
    }) as never);
  tool("make", "makes a situation with virtual PCs, five backups on each, their history, files, disks and clouds. Whatever virtual there was is replaced. It is seen on the dashboard of the administrator whose key this is.", z.object({
    pcs: z.number().int().min(1).max(10).default(3), runs: z.number().int().min(10).max(365).default(30).describe("Backups each one has made so far, one a day"), files: z.number().int().min(1).max(100).default(30).describe("Backup files kept by each"),
    problems: z.array(z.enum(["low_space", "cloud_disconnected", "old_version", "overdue"])).default([]), drills: z.boolean().default(true).describe("With a history of restore tests"), results: ENDS.default("mixed").describe("How backups and restore tests end, also those started later"),
  }));
  tool("run_backup", "starts one virtual backup, or all of them. They go on after this answer, some seconds for each step and one at a time on each PC: virtual_results tells how they ended.", z.object({ backup: which.optional().describe("Without it: all"), results: ENDS.optional().describe("How backups and restore tests end from now on") }));
  tool("drill", "starts or stops a virtual restore test of one backup. It takes about ten seconds: virtual_results tells how it ended.", z.object({ backup: which, action: z.enum(["start", "stop"]).default("start") }));
  tool("results", "how the virtual PCs, disks, backups and restore tests are, and why backups failed. With backup: its latest runs and restore tests.", z.object({ after: z.string().optional().describe("next for more PCs and backups"), startedAfter: z.string().optional().describe("nextStarted from run_backup"), backup: which.optional(), limit: z.number().int().min(1).max(100).default(20).describe("Runs of the one backup, newest first") }), true);
  tool("clear", "takes everything virtual away. Real backups are not touched.", z.object({}));
}
