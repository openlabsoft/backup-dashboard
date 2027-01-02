import { restoreText } from "./words";
import fs from "node:fs/promises";
import path from "node:path";
import { lasted } from "./daily";
import { fullIn } from "./full-in";
import { stepText } from "./steps";
import type { Hold, LogEntry, RoomView } from "./types";
import { type Texts, translator } from "./words";

// What is told about a backup that ended, in the language of the messages.
const LONGEST = 200; // letters, all that Kakao takes

export const dictionary = async (id: string): Promise<Texts> => JSON.parse(await fs.readFile(path.join(process.cwd(), "src", "i18n", `${id}.json`), "utf8").catch(() => "{}"));
export async function speaker(language = "ko") {
  if (language === "ko") return (s: string) => s;
  return translator(...await Promise.all([dictionary("en"), language === "en" ? {} : dictionary(language)]));
}

const when = (at: number, language: string) => {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language === "ko" ? "ko-KR" : language, options).format(at);
  if (language !== "ko") return part({ weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${part({ month: "long", day: "numeric" })}(${part({ weekday: "short" })}) ${part({ hour: "numeric", minute: "2-digit" })}`;
};

function size(n: number, language: string) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  for (; n >= 1024 && i < units.length - 1; i++) n /= 1024;
  return `${n.toLocaleString(language, { maximumFractionDigits: n < 10 && i > 0 ? 1 : 0 })}${language === "ko" ? "" : " "}${units[i]}`;
}


export type Ended = Pick<LogEntry, "ok" | "message" | "size" | "step" | "stepNo" | "stepOf"> & { durationMs?: number };

// kind, card, pc, at: for the app on the phone, which sorts the messages by them. pc: when it is not this one.
export type Words = { name: string; ok: boolean; title: string; long: string; short: string; kind: "failed" | "space" | "offline" | "restore" | "succeeded" | "test" | "report"; card?: string; pc?: string; about?: "usual"; job?: string; at: number }; // about: what it is more exactly, for an app that knows that. An older one goes by the kind. job: the card of this PC whose backup failed, which the app can start again

// That other PCs can no longer be reached, or can again. `since`: when the first of them was last there.
export async function composePcs(names: string[], back: boolean, since: number, language = "ko"): Promise<Words> {
  const tr = await speaker(language);
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, most - 1)}…` : s);
  const name = names.join(", ");
  const title = `${back ? `✅ ${tr("PC 다시 연결됨")}` : `🔴 ${tr("PC 연결 끊김")}`}: ${name}`;
  const rest = [`${tr("끊긴 시각")}: ${when(since, language)}`, ...(back ? [] : [tr("PC 꺼짐, 네트워크 문제 또는 백업 대시보드 꺼짐")])].join("\n");
  return { name, kind: "offline", pc: name, at: Date.now(), ok: back, title, long: `${title}\n${rest}`, short: `${cut(title, LONGEST - rest.length - 1)}\n${rest}` };
}

// That a cloud no longer lets this program in, or, with `ends`, will not from then on.
export async function composeCut(cloud: string, ends: string | undefined, names: string[], language = "ko"): Promise<Words> {
  const tr = await speaker(language);
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
  const name = tr(cloud);
  const title = `${ends ? `⚠️ ${tr("클라우드 연결 곧 끊김")}` : `🔴 ${tr("클라우드 연결 끊김")}`}: ${name}`;
  const rest = [...(ends ? [`${tr("끊기는 시각")}: ${when(Date.parse(ends), language)}`] : []), tr("다시 연결할 때까지 백업 실패. 대시보드의 백업 설정에서 연결 필요")];
  const all = (names: string) => [title, `${tr("백업")}: ${names}`, ...rest].join("\n");
  const list = names.join(", ");
  return { name, kind: "failed", card: list, at: Date.now(), ok: false, title, long: all(list), short: all(cut(list, Math.max(10, LONGEST - all("").length))) };
}

// That the newest backup could not be unpacked. The backups themselves go on.
export async function composeDrill(name: string, why: string, durationMs: number, language = "ko", next: number | null = null, held = false): Promise<Words> { // held: it could not be held, which says nothing about the backup
  const tr = await speaker(language);
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
  why = restoreText(why);
  const title = held ? `🟡 ${tr("복원 테스트 못 함")}: ${name}` : `🔴 ${tr("복원 테스트 실패")}: ${name}`;
  const all = (head: string, why: string) => [head, why, `${tr("걸린 시간")}: ${lasted(durationMs, language)}`, ...(next === null ? [] : [`${tr("다음 테스트")}: ${when(next, language)}`])].join("\n");
  const head = cut(title, 60);
  return { name, kind: "restore", card: name, at: Date.now(), ok: false, title, long: all(title, tr(why)), short: all(head, cut(tr(why), LONGEST - all(head, "").length)) };
}

// That a backup was much smaller than usual, and that nothing older is deleted now.
export async function composeOdd(name: string, { size: now, usual }: Hold, sync: boolean, language = "ko"): Promise<Words> {
  const tr = await speaker(language);
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
  const title = `⚠️ ${tr("평소보다 용량이 크게 줄어듦")}: ${name}`;
  const rest = [`${tr("이번 용량")}: ${size(now, language)}`, `${tr("평소 용량")}: ${size(usual, language)}`, tr(sync ? "지운 파일 처리 멈춤" : "오래된 백업 자동 삭제 멈춤"), tr("대시보드의 백업 카드에서 확인 필요")].join("\n");
  return { name, kind: "failed", about: "usual", card: name, at: Date.now(), ok: false, title, long: `${title}\n${rest}`, short: `${cut(title, LONGEST - rest.length - 1)}\n${rest}` };
}

// That there is little room left for a backup, at one or more of its places.
export type Short = RoomView & { name: string };
export async function composeRoom(name: string, places: Short[], language = "ko"): Promise<Words> {
  const tr = await speaker(language);
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
  const title = `${places.some((p) => p.short === 2) ? `🔴 ${tr("용량 부족")}` : `⚠️ ${tr("용량 얼마 안 남음")}`}: ${name}`;
  const rest = places.map((p) => [p.name, `${tr("남은 용량")}: ${size(p.free ?? 0, language)} / ${size(p.total ?? 0, language)}`, ...(p.more ? [`${tr("더 필요한 용량")}: ${tr("약")} ${size(p.more, language)}`] : [])].map((s, i) => (i ? s : tr(s))).join("\n")).join("\n");
  return { name, kind: "space", card: name, at: Date.now(), ok: false, title, long: `${title}\n${rest}`, short: cut(`${cut(title, 60)}\n${rest}`, LONGEST) };
}

// That a disk or a cloud will be full in some days, if it goes on as in the last weeks. names: the backups on it.
export type Filling = { name: string; account?: string; names: string[]; free: number; total: number; days: number };
export async function composeFull({ name: disk, account, names, free, total, days }: Filling, language = "ko"): Promise<Words> {
  const tr = await speaker(language);
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
  const name = `${tr(disk)}${account ? ` (${account})` : ""}`, title = `⚠️ ${tr("곧 가득 참")}: ${name}`;
  const head = [title, tr(fullIn(days)), `${tr("남은 용량")}: ${size(free, language)} / ${size(total, language)}`].join("\n"), list = names.map((one) => one || tr("이름 없는 백업")).join(", ");
  const all = (list: string) => `${head}\n${tr("백업")}: ${list}`;
  return { name, kind: "space", card: list, at: Date.now(), ok: false, title, long: all(list), short: cut(all(cut(list, Math.max(10, LONGEST - all("").length))), LONGEST) };
}

// `next`: null when it is not going to run by itself.
export async function compose(name: string, entry: Ended, next: number | null, language = "ko"): Promise<Words> {
  const tr = await speaker(language);
  const title = `${entry.ok ? `✅ ${tr("백업 성공")}` : `🔴 ${tr("백업 실패")}`}: ${name}`;
  const soon = next !== null && next <= Date.now() + 60000;
  const rest = [
    ...(entry.ok && entry.size !== undefined ? [`${tr("용량")}: ${size(entry.size, language)}`] : []),
    ...(entry.durationMs ? [`${tr("걸린 시간")}: ${lasted(entry.durationMs, language)}`] : []),
    `${tr(entry.ok ? "다음 백업" : "다시 백업")}: ${next === null ? tr("없음 (자동 백업 꺼짐)") : soon ? tr("곧 시작") : when(next, language)}`,
  ];
  const where = entry.step ? [tr(`${stepText(entry)}에서 멈춤${entry.stepOf ? ` (모두 ${entry.stepOf}단계)` : ""}`)] : [];
  const why = tr(entry.message);
  const all = (head: string, why: string) => [head, ...where, why, ...rest].join("\n");
  // The time of the next one is never what is cut off.
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
  const head = cut(title, 60);
  return { name, kind: entry.ok ? "succeeded" : "failed", card: name, at: Date.now(), ok: entry.ok, title, long: all(title, why), short: all(head, cut(why, LONGEST - all(head, "").length)) };
}
