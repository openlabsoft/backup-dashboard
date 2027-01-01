import os from "node:os";
import { clockTime, gather, lookAtRooms, sendNow, some, waysText, yes } from "./daily-send";
import { spacesOf } from "./daily";
import { mask } from "./log";
import { deliver, reportWays } from "./notify";
import { NAME, WAYS } from "./notify-base";
import type { Words } from "./notify-words";
import type { Diff } from "./records";
import { reportClock } from "./report-clock";
import { addAct, read, update } from "./store";
import { dueAt, nextDue, WEEKLY, type WeeklyKept, weeklyOf, type WeeklySettings, weeklyWords } from "./weekly";

// The weekly summary as it is sent: once a week, of this PC and all that are looked after from here, in one message.
export async function composeWeekly(due: number): Promise<Words> {
  const { jobs, pcs, online, unread, language, tr, logOf, nameOf, pcOf } = await gather();
  const away = pcs.filter((p) => !p.online || unread.has(p.id)).map((p) => p.name);
  const figures = weeklyOf(due, jobs.map((job) => ({ name: nameOf(job), pc: pcOf(job), log: logOf(job) })), spacesOf(jobs, pcOf, (job) => !job.pc || online.has(job.pc)), away);
  const { ok, title, long, short } = weeklyWords(figures, tr, language, pcs.length > 1 ? "" : os.hostname());
  return { name: tr("주간 요약"), kind: "report", at: Date.now(), ok, title, long: mask(long), short: mask(short) };
}
// As it would be sent today.
export const sendWeeklyNow = () => sendNow("weekly", "주간 요약", () => composeWeekly(Date.now()));

const withUsual = (its?: WeeklyKept) => ({ ...WEEKLY, ...its });
const DAYS = "일월화수목금토";
export async function saveWeekly(body: Record<string, unknown>) {
  const next: Partial<WeeklySettings> = {};
  if (body.on !== undefined) next.on = yes(body.on);
  if (body.ways !== undefined) next.ways = some(body.ways, WAYS);
  if (body.time !== undefined) next.time = clockTime(body.time);
  if (body.day !== undefined) {
    if (!Number.isInteger(body.day) || (body.day as number) < 0 || (body.day as number) > 6) throw new Error("요일이 올바르지 않음");
    next.day = body.day as number;
  }
  await update((d) => {
    const all = (d.notify ??= {}), before = { ...withUsual(all.weekly), ways: reportWays("weekly", all) as string[] }, now = { ...before, ...next };
    const word = (on: boolean) => (on ? "켜짐" : "꺼짐"), when = ({ day, time }: WeeklySettings) => `${DAYS[day]}요일 ${time}`;
    const diff = ([["주간 요약 받기", word(before.on), word(now.on)], ["주간 요약 받을 시각", when(before), when(now)], ["주간 요약 받을 곳", waysText(before.ways), waysText(now.ways)]] satisfies Diff[]).filter(([, was, is]) => was !== is);
    // The first one comes when its time comes next, not for one that has passed.
    all.weekly = { ...all.weekly, ...next, ...((next.on || next.time !== undefined || next.day !== undefined) && { last: dueAt(Date.now(), now) }) };
    if (diff.length) addAct(d, null, "주간 요약 설정 저장", "did", undefined, { kind: "settings", diff });
  });
}

// The newest one that was not sent yet, however long ago it was due; of several that were missed only that one.
const isDue = (its: WeeklyKept | undefined, now: number) => !!its?.on && (its.last ?? 0) < dueAt(now, withUsual(its));
const clock = reportClock("weekly summary", ({ notify }, now) => {
  const its = notify?.weekly;
  return !its?.on ? undefined : isDue(its, now) ? dueAt(now, withUsual(its)) : nextDue(now, withUsual(its));
}, async (now) => {
  await lookAtRooms();
  const due = dueAt(now, withUsual((await read()).notify?.weekly)), words = await composeWeekly(due);
  const ways = await update((d) => {
    const its = d.notify?.weekly;
    if (!isDue(its, now) || dueAt(now, withUsual(its)) !== due) return []; // switched off or changed meanwhile
    // Written down first: rather none than the same one twice.
    its!.last = due;
    const ways = reportWays("weekly", d.notify);
    if (!ways.length) addAct(d, null, "주간 요약 전송 안 됨. 받을 곳 없음", "failed", "");
    return ways;
  });
  if (!ways.length) return;
  const went = await deliver(ways, words);
  if (went.length) await update((d) => addAct(d, null, `주간 요약 전송 (${went.map((w) => NAME[w]).join(", ")})`, "ok", ""));
});
export const startWeekly = clock.start, stopWeekly = clock.stop;
