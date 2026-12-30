import os from "node:os";
import { DAILY, DAILY_PARTS, DAILY_WAIT, type DailySettings, dailyWords, dayBegin, type DailyKept, figuresOf, partsOf } from "./daily";
import { readDrills } from "./drill-log";
import { list } from "./engine";
import { mask, warn } from "./log";
import { dailyWays, deliver, deliverNow, lookOsLanguage, noticeLanguage } from "./notify";
import { NAME, WAYS } from "./notify-base";
import { speaker, type Words } from "./notify-words";
import { pcsView, through, together } from "./pcs";
import type { Diff } from "./records";
import { addAct, read, readHistory, shared, update } from "./store";
import type { DrillRecord, LogEntry } from "./types";

// The daily report as it is sent: about the day before, once a day, of this PC and all that are looked after from here, in one message.
const TICK = 30 * 1000;
const WARM = 15 * 1000; // how much room there is comes a moment after it was asked for
const PAGE = 5; // of the drill log of another PC, at most

const no2 = (n: number) => String(n).padStart(2, "0");
const dateOf = (when: number) => { const d = new Date(when); return `${d.getFullYear()}-${no2(d.getMonth() + 1)}-${no2(d.getDate())}`; };
function timeOn(when: number, time: string) { const [h, m] = time.split(":").map(Number); return new Date(when).setHours(h, m, 0, 0); }

// What was asked of another PC. Undefined: it is away, or has an older version.
const far = async <T>(pc: string, url: string) => {
  try {
    const { status, body } = await through(pc, "view", "GET", url, undefined);
    return status < 400 ? body as T : undefined;
  } catch { return undefined; }
};
async function farDrills(pc: string, from: number) {
  const records: DrillRecord[] = [];
  for (let i = 0; i < PAGE; i++) {
    const some = await far<{ records: DrillRecord[]; more: boolean }>(pc, `/api/drills?from=${records.length}`);
    if (!some) return null;
    if (!some.records?.length) break;
    records.push(...some.records);
    if (!some.more || Date.parse(records.at(-1)!.at) < from) break;
  }
  return records;
}

export async function composeDaily(day: number): Promise<Words> {
  const data = await read(), own = await list(data);
  const { list: pcs } = pcsView(data.pcs, data.bosses, own), { jobs } = together(data.pcs, { jobs: own, trash: [], depots: [] });
  const logs = new Map<string, LogEntry[]>(), online = new Set(pcs.filter((p) => p.online).map((p) => p.id));
  const unread = new Set<string>();
  await Promise.all(jobs.map(async (job) => {
    const log = !job.pc ? await readHistory(job.id) : online.has(job.pc) ? (await far<{ log: LogEntry[] }>(job.pc, `/api/jobs/${job.id}/log`))?.log : undefined;
    if (!log) unread.add(job.pc!);
    logs.set(job.id, log ?? job.log);
  }));
  const drills = (await Promise.all(pcs.map(async (p) => (!p.id ? await readDrills() : p.online ? await farDrills(p.id, day) ?? (unread.add(p.id), []) : []).map((r) => ({ ...r, pc: p.id }))))).flat();
  await lookOsLanguage();
  const language = noticeLanguage(data.notify), tr = await speaker(language);
  const figures = figuresOf({
    day, now: Date.now(), jobs, logOf: (job) => logs.get(job.id)!, drills, pcs, unread: [...unread], language,
    nameOf: (job) => job.name || tr("이름 없는 백업"), pcOf: (job) => (pcs.length > 1 ? pcs.find((p) => p.id === (job.pc ?? ""))?.name ?? "" : ""),
  });
  const { ok, title, long, short } = dailyWords(figures, partsOf(data.notify?.daily), tr, language, pcs.length > 1 ? "" : os.hostname());
  return { name: tr("일일 보고서"), ok, title, long: mask(long), short: mask(short) };
}

// A day as it is written in an address, "2026-12-29". Not one that is still to come.
export function readDay(text: unknown): number {
  const [, y, m, d] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(typeof text === "string" ? text : "") ?? [];
  const day = y ? new Date(Number(y), Number(m) - 1, Number(d)).getTime() : NaN;
  if (Number.isNaN(day) || day > Date.now()) throw new Error("날짜가 올바르지 않음");
  return day;
}

export async function sendDailyNow(day: number): Promise<string> {
  const ways = dailyWays((await read()).notify);
  if (!ways.length) throw new Error("받을 곳 없음");
  const went = await deliverNow(ways, await composeDaily(day));
  const good = went.filter((w) => w.error === null).map((w) => NAME[w.way]), bad = went.filter((w) => w.error !== null);
  await update((d) => {
    if (good.length) addAct(d, null, `일일 보고서 전송 (${good.join(", ")})`, "ok");
    for (const { way, error } of bad) addAct(d, null, `${NAME[way]} 알림 전송 실패. ${error}`, "failed");
  });
  if (bad.length) throw new Error(bad.map(({ way, error }) => `${NAME[way]}: ${error}`).join(" / "));
  return `전송 완료 (${good.join(", ")})`;
}

const some = <T extends string>(value: unknown, of: readonly T[]) => {
  if (!Array.isArray(value) || !value.every((one) => of.includes(one as T))) throw new Error("값이 올바르지 않음");
  return of.filter((one) => value.includes(one));
};
const yes = (value: unknown) => { if (typeof value !== "boolean") throw new Error("값이 올바르지 않음"); return value; };
const PARTS = DAILY_PARTS.map(([id]) => id);
export async function saveDaily(body: Record<string, unknown>) {
  const next: Partial<DailySettings> = {};
  if (body.on !== undefined) next.on = yes(body.on);
  if (body.skip !== undefined) next.skip = yes(body.skip);
  if (body.ways !== undefined) next.ways = some(body.ways, WAYS);
  if (body.parts !== undefined) next.parts = some(body.parts, PARTS);
  if (body.time !== undefined) {
    if (typeof body.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time)) throw new Error("시각이 올바르지 않음");
    next.time = body.time;
  }
  await update((d) => {
    const all = (d.notify ??= {}), before = { ...DAILY, ...all.daily, parts: partsOf(all.daily), ways: dailyWays(all) as string[] }, now = { ...before, ...next };
    const word = (on?: boolean) => (on ? "켜짐" : "꺼짐"), names = (ways: string[]) => WAYS.filter((w) => ways.includes(w)).map((w) => NAME[w]).join(", ");
    const parts = (of: string[]) => DAILY_PARTS.filter(([id]) => of.includes(id)).map(([, name]) => name).join(", ");
    const diff = ([["일일 보고서 받기", word(before.on), word(now.on)], ["일일 보고서 받을 시각", before.time, now.time], ["일일 보고서 받을 곳", names(before.ways), names(now.ways)], ["아무 일 없는 날은 건너뛰기", word(before.skip), word(now.skip)], ["일일 보고서에 넣을 내용", parts(before.parts), parts(now.parts)]] satisfies Diff[]).filter(([, was, is]) => was !== is);
    all.daily = { ...all.daily, ...next, ...(next.parts && { seen: PARTS }) };
    // Today's is only sent when its time is still to come.
    if (next.on || next.time) all.daily.last = Date.now() >= timeOn(Date.now(), now.time) ? dateOf(Date.now()) : undefined;
    if (diff.length) addAct(d, null, "일일 보고서 설정 저장", "did", undefined, { kind: "settings", diff });
  });
}

let timer: NodeJS.Timeout | undefined, awake = Date.now(), ticked = Date.now(), busy = false;
async function look() {
  const now = Date.now();
  if (now - ticked > TICK * 3) awake = now; // the PC slept: the other PCs get their time to come back
  ticked = now;
  if (busy || shared.updating || now - awake < DAILY_WAIT) return;
  const due = (its?: DailyKept) => !!its?.on && now >= timeOn(now, its.time ?? DAILY.time) && its.last !== dateOf(now);
  if (!due((await read()).notify?.daily)) return;
  busy = true;
  try {
    await list(); // looks how much room there is
    await new Promise((done) => setTimeout(done, WARM));
    const words = await composeDaily(dayBegin(now, -1));
    // Written down first: rather none than the same one twice.
    const go = await update((d) => {
      const its = d.notify?.daily;
      if (!due(its)) return null; // switched off meanwhile
      its!.last = dateOf(now);
      const ways = dailyWays(d.notify), quiet = !!its!.skip && words.ok;
      if (quiet) addAct(d, null, "일일 보고서 건너뜀. 아무 일 없음", "off", "");
      else if (!ways.length) addAct(d, null, "일일 보고서 전송 안 됨. 받을 곳 없음", "failed", "");
      return quiet ? [] : ways;
    });
    if (!go?.length) return;
    const went = await deliver(go, words);
    if (went.length) await update((d) => addAct(d, null, `일일 보고서 전송 (${went.map((w) => NAME[w]).join(", ")})`, "ok", ""));
  } finally { busy = false; }
}
export function startDaily() {
  awake = ticked = Date.now();
  timer ??= setInterval(() => void look().catch((e) => warn("daily report not sent:", (e as Error).message)), TICK);
}
export function stopDaily() { clearInterval(timer); timer = undefined; }
