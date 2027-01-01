import { readLog } from "./read-log";
import { drillUrl, loadTests, type TestPage } from "./test-selection";
import os from "node:os";
import { no2 } from "./names";
import { DAILY, DAILY_PARTS, type DailySettings, dailyWords, dayBegin, type DailyKept, figuresOf, partsOf } from "./daily";
import { readDrills } from "./drill-log";
import { list } from "./job-list";
import { mask } from "./log";
import { deliver, deliverNow, lookOsLanguage, noticeLanguage, reportWays } from "./notify";
import { NAME, WAYS } from "./notify-base";
import { speaker, type Words } from "./notify-words";
import { pcsView, through, together } from "./pcs";
import type { Diff } from "./records";
import { reportClock } from "./report-clock";
import { addAct, read, readHistory, update } from "./store";
import type { JobView, LogEntry } from "./types";

// The daily report as it is sent: about the day before, once a day, of this PC and all that are looked after from here, in one message.
const WARM = Number(process.env.BACKUP_REPORT_WARM_MS) || 15 * 1000; // how much room there is comes a moment after it was asked for
export async function lookAtRooms() { await list(); await new Promise((done) => setTimeout(done, WARM)); }

const dateOf = (when: number) => { const d = new Date(when); return `${d.getFullYear()}-${no2(d.getMonth() + 1)}-${no2(d.getDate())}`; };
export function timeOn(when: number, time: string) { const [h, m] = time.split(":").map(Number); return new Date(when).setHours(h, m, 0, 0); }

async function far(pc: string, url: string) {
  const { status, body } = await through(pc, "view", "GET", url, undefined);
  if (status >= 400) throw new Error((body as { error?: string })?.error ?? "처리 실패");
  return body;
}
async function farDrills(pc: string, day: number) {
  try {
    const { records } = await loadTests(async (from, after) => {
      const page = await far(pc, drillUrl(from, after)) as TestPage;
      if (page.records.length && Date.parse(page.records.at(-1)!.at) < day) page.more = false;
      return page;
    });
    return records;
  } catch { return null; }
}

// Every card of this PC and of all that are looked after from here, with its log. unread: PCs of which that could not be read.
export async function gather() {
  const data = await read(), own = await list(data);
  const { list: pcs } = pcsView(data.pcs, data.bosses, own), { jobs } = together(data.pcs, { jobs: own, trash: [], depots: [] });
  const logs = new Map<string, LogEntry[]>(), online = new Set(pcs.filter((p) => p.online).map((p) => p.id));
  const unread = new Set<string>();
  await Promise.all(jobs.map(async (job) => {
    const log = !job.pc ? await readHistory(job.id) : online.has(job.pc) ? await readLog(job.id, (url) => far(job.pc!, url)).catch(() => undefined) : undefined;
    if (!log) unread.add(job.pc!);
    logs.set(job.id, log ?? job.log);
  }));
  await lookOsLanguage();
  const language = noticeLanguage(data.notify), tr = await speaker(language);
  return {
    data, jobs, pcs, online, unread, language, tr, logOf: (job: JobView) => logs.get(job.id)!,
    nameOf: (job: JobView) => job.name || tr("이름 없는 백업"), pcOf: (job: JobView) => (pcs.length > 1 ? pcs.find((p) => p.id === (job.pc ?? ""))?.name ?? "" : ""),
  };
}

export async function composeDaily(day: number): Promise<Words> {
  const { data, jobs, pcs, unread, language, tr, logOf, nameOf, pcOf } = await gather();
  const drills = (await Promise.all(pcs.map(async (p) => (!p.id ? await readDrills() : p.online ? await farDrills(p.id, day) ?? (unread.add(p.id), []) : []).map((r) => ({ ...r, pc: p.id }))))).flat();
  const figures = figuresOf({
    day, now: Date.now(), jobs, logOf, drills, pcs, unread: [...unread], language, nameOf, pcOf,
  });
  const { ok, title, long, short } = dailyWords(figures, partsOf(data.notify?.daily), tr, language, pcs.length > 1 ? "" : os.hostname());
  return { name: tr("일일 보고서"), kind: "report", at: Date.now(), ok, title, long: mask(long), short: mask(short) };
}

// A day as it is written in an address, "2026-12-29". Not one that is still to come.
export function readDay(text: unknown): number {
  const [, y, m, d] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(typeof text === "string" ? text : "") ?? [];
  const day = y ? new Date(Number(y), Number(m) - 1, Number(d)).getTime() : NaN;
  if (Number.isNaN(day) || day > Date.now()) throw new Error("날짜가 올바르지 않음");
  return day;
}

export const sendDailyNow = (day: number) => sendNow("daily", "일일 보고서", () => composeDaily(day));
export async function sendNow(which: "daily" | "weekly", name: string, compose: () => Promise<Words>): Promise<string> {
  const ways = reportWays(which, (await read()).notify);
  if (!ways.length) throw new Error("받을 곳 없음");
  const went = await deliverNow(ways, await compose());
  const good = went.filter((w) => w.error === null).map((w) => NAME[w.way]), bad = went.filter((w) => w.error !== null);
  await update((d) => {
    if (good.length) addAct(d, null, `${name} 전송 (${good.join(", ")})`, "ok");
    for (const { way, error } of bad) addAct(d, null, `${NAME[way]} 알림 전송 실패. ${error}`, "failed");
  });
  if (bad.length) throw new Error(bad.map(({ way, error }) => `${NAME[way]}: ${error}`).join(" / "));
  return `전송 완료 (${good.join(", ")})`;
}

export const some = <T extends string>(value: unknown, of: readonly T[]) => {
  if (!Array.isArray(value) || !value.every((one) => of.includes(one as T))) throw new Error("값이 올바르지 않음");
  return of.filter((one) => value.includes(one));
};
export const yes = (value: unknown) => { if (typeof value !== "boolean") throw new Error("값이 올바르지 않음"); return value; };
export const clockTime = (value: unknown) => { if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error("시각이 올바르지 않음"); return value; };
export const waysText = (ways: string[]) => WAYS.filter((w) => ways.includes(w)).map((w) => NAME[w]).join(", ");
const PARTS = DAILY_PARTS.map(([id]) => id);
export async function saveDaily(body: Record<string, unknown>) {
  const next: Partial<DailySettings> = {};
  if (body.on !== undefined) next.on = yes(body.on);
  if (body.skip !== undefined) next.skip = yes(body.skip);
  if (body.ways !== undefined) next.ways = some(body.ways, WAYS);
  if (body.parts !== undefined) next.parts = some(body.parts, PARTS);
  if (body.time !== undefined) {
    next.time = clockTime(body.time);
  }
  await update((d) => {
    const all = (d.notify ??= {}), before = { ...DAILY, ...all.daily, parts: partsOf(all.daily), ways: reportWays("daily", all) as string[] }, now = { ...before, ...next };
    const word = (on?: boolean) => (on ? "켜짐" : "꺼짐");
    const parts = (of: string[]) => DAILY_PARTS.filter(([id]) => of.includes(id)).map(([, name]) => name).join(", ");
    const diff = ([["일일 보고서 받기", word(before.on), word(now.on)], ["일일 보고서 받을 시각", before.time, now.time], ["일일 보고서 받을 곳", waysText(before.ways), waysText(now.ways)], ["아무 일 없는 날은 건너뛰기", word(before.skip), word(now.skip)], ["일일 보고서에 넣을 내용", parts(before.parts), parts(now.parts)]] satisfies Diff[]).filter(([, was, is]) => was !== is);
    all.daily = { ...all.daily, ...next, ...(next.parts && { seen: PARTS }) };
    // Today's is only sent when its time is still to come.
    if (next.on || next.time) all.daily.last = Date.now() >= timeOn(Date.now(), now.time) ? dateOf(Date.now()) : undefined;
    if (diff.length) addAct(d, null, "일일 보고서 설정 저장", "did", undefined, { kind: "settings", diff });
  });
}

const clock = reportClock("daily report", ({ notify }, now) => {
  const its = notify?.daily;
  return its?.on ? timeOn(its.last === dateOf(now) ? dayBegin(now, 1) : now, its.time ?? DAILY.time) : undefined;
}, async (now) => {
  const due = (its?: DailyKept) => !!its?.on && now >= timeOn(now, its.time ?? DAILY.time) && its.last !== dateOf(now);
  await lookAtRooms();
  const words = await composeDaily(dayBegin(now, -1));
  // Written down first: rather none than the same one twice.
  const go = await update((d) => {
    const its = d.notify?.daily;
    if (!due(its)) return null; // switched off meanwhile
    its!.last = dateOf(now);
    const ways = reportWays("daily", d.notify), quiet = !!its!.skip && words.ok;
    if (quiet) addAct(d, null, "일일 보고서 건너뜀. 아무 일 없음", "off", "");
    else if (!ways.length) addAct(d, null, "일일 보고서 전송 안 됨. 받을 곳 없음", "failed", "");
    return quiet ? [] : ways;
  });
  if (!go?.length) return;
  const went = await deliver(go, words);
  if (went.length) await update((d) => addAct(d, null, `일일 보고서 전송 (${went.map((w) => NAME[w]).join(", ")})`, "ok", ""));
});
export const startDaily = clock.start, stopDaily = clock.stop;
