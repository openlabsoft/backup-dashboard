import { TYPE_NAME } from "../names";
import { diffOf, type Diff, type Kept, type Kind, kindsOf, type Rec } from "../records";
import type { Act, KeyView, Level, MemberView, TrashView } from "../types";
import { OURS } from "../virtual-id";
import type { ListId, Lists } from "../virtual-scene";
import { card, typeAt } from "./scene";
import { cardsOn, pcOf, put, stir, w } from "./world";

// The lists of the page that PCs, cards, backups and files do not fill: the trash, the members, the PCs this one is looked after from, the keys, and the records of everything but backups and restore tests.
// All of it is only for looking at and for pressing its buttons. Nobody can sign in as such a member, there is no key behind such a key, and the real ones are never looked at from here.
export type Boss = { id: string; name: string; online: boolean };
export type Told = { rev: number; members: number; keys: number; waits: number; acts: Act[] }; // what a page is told by itself; it asks for the rest. acts: the newest
type Done = { pc: string; act: Kept; rec: Rec; at: number };
const HOUR = 3_600_000, DAY = 24 * HOUR, YEAR = 365 * DAY;
const NEWEST = 50, PAGE = 100; // of the activity: the same as in store.ts and activity.controller.ts
const LEVELS: Level[] = ["view", "edit", "delete"], TOOLS = ["Claude", "Codex"], PEOPLE = 5;
const RECORDS: ListId[] = ["move", "copy", "pc", "job", "settings", "binned", "version"];
const range = (n = 0) => Array.from({ length: n }, (_, i) => i);
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

export class Others {
  rev = 0;
  trash: TrashView[] = [];
  bosses: Boss[] = [];
  members: MemberView[] = [];
  keys: KeyView[] = [];
  done: Done[] = []; // the newest first
  constructor(rev = 0) { this.rev = rev; } // goes on when everything is new, so that a page never takes the one for the other
  get told(): Told { return { rev: this.rev, members: this.members.length, keys: this.keys.length, waits: this.members.filter((m) => m.waits).length, acts: this.done.slice(0, NEWEST).map(({ act }) => act) }; }
}
const changed = (pc = "") => { w.others.rev++; stir(pc); };

// Fills them with as many as were asked for, on the PCs there are.
export function fill(lists: Lists) {
  const { others, pcs } = w, on = (i: number) => pcs[i % pcs.length].id;
  if (!pcs.length) return;
  const each = Math.ceil(Math.max(0, ...pcs.slice(0, 1).map((p) => w.jobs.on(p.id))) / 15);
  others.trash = range(lists.trash).map((i) => { const type = typeAt(i), nth = each + 1 + Math.floor(i / 15); return { id: `${OURS}trash-${i + 1}`, pc: on(i), type, name: `가상 ${TYPE_NAME[type]} ${String(nth).padStart(2, "0")}`, at: ago(HOUR + (i * YEAR) / lists.trash!) }; });
  others.bosses = range(lists.bosses).map((i) => ({ id: `${OURS}boss-${i + 1}`, name: `가상 본부 ${i + 1}`, online: i % 3 !== 2 }));
  const person = (what: string, name: string, waits: boolean, all: number) => (i: number): MemberView => ({ id: `${OURS}${what}-${i + 1}`, name: `${name} ${i + 1}`, level: waits ? "view" : LEVELS[i % LEVELS.length], waits, at: ago(HOUR + (i * YEAR) / all) });
  others.members = [...range(lists.asks).map(person("ask", "가상 신청자", true, lists.asks!)), ...range(lists.members).map(person("member", "가상 회원", false, lists.members!))];
  others.keys = range(lists.keys).map((i) => ({ id: `${OURS}key-${i + 1}`, name: `가상 ${TOOLS[i % 2]} ${i + 1}`, level: "edit", at: ago(HOUR + (i * YEAR) / lists.keys!) }));
  others.done = RECORDS.flatMap((of, k) => range(lists[of]).map((i): Done => { const at = Date.now() - (i + (k + 1) / 10) * (YEAR / lists[of]!); return record(of, i, on(i), at); })).sort((a, b) => b.at - a.at);
  others.rev++;
  for (const { id } of [{ id: "" }, ...pcs]) stir(id);
}

// ---- What was done, in the words of the real ones

type Made = { text: string; tone?: Act["tone"]; own?: true; auto?: true; kind?: Kind; diff?: Diff[]; facts?: [string, string][]; size?: number; ms?: number }; // own: it is about a card; auto: nobody pressed anything
const FROM = "D:\\virtual\\backup", TO = "E:\\virtual\\backup", STORE = "가상 영구 저장소";
const MB = 1e6;
const WORDS: Partial<Record<ListId, ((i: number) => Made)[]>> = {
  move: [
    (i) => ({ text: `저장 위치 변경 완료 ${TO}`, tone: "ok", own: true, kind: "move", facts: [["저장 위치", "저장 위치"], ["원래 위치", FROM], ["새 위치", TO], ["백업 파일", `${3 + (i % 20)}개`]], size: (300 + i) * MB, ms: 60_000 + i * 1000 }),
    () => ({ text: `저장 위치 변경 실패 ${TO} (빈 용량이 모자람)`, tone: "failed", own: true, kind: "move", facts: [["원래 위치", FROM], ["새 위치", TO], ["이유", "빈 용량이 모자람"]], ms: 9000 }),
    () => ({ text: `저장 위치 변경 취소 ${TO}`, tone: "off", own: true, kind: "move", facts: [["원래 위치", FROM], ["새 위치", TO]], ms: 4000 }),
  ],
  copy: [
    (i) => ({ text: `백업 파일 복사 완료 ${STORE}`, tone: "ok", own: true, kind: "copy", facts: [["영구 저장소", STORE], ["백업 파일", `${1 + (i % 5)}개`]], size: (500 + i) * MB, ms: 30_000 + i * 1000 }),
    (i) => ({ text: `백업 파일 복사 완료 ${STORE}`, tone: "ok", own: true, kind: "copy", facts: [["영구 저장소", STORE], ["백업 파일", "1개"]], size: (200 + i) * MB, ms: 20_000 + i * 1000 }),
    () => ({ text: `백업 파일 복사 실패 ${STORE} (빈 용량이 모자람)`, tone: "failed", own: true, kind: "copy", facts: [["영구 저장소", STORE], ["이유", "빈 용량이 모자람"]], ms: 7000 }),
    () => ({ text: `백업 파일 복사 취소 ${STORE}`, tone: "off", own: true, kind: "copy", facts: [["영구 저장소", STORE]], ms: 5000 }),
  ],
  pc: [
    (i) => ({ text: `가상 PC ${i + 1} PC 연결` }), (i) => ({ text: `가상 PC ${i + 1} PC 연결 끊음`, tone: "off" }), (i) => ({ text: `본부 PC에 연결 (가상 본부 ${i + 1})` }), (i) => ({ text: `본부 PC와 연결 끊음 (가상 본부 ${i + 1})`, tone: "off" }),
  ],
  job: [() => ({ text: "새로 추가", own: true })],
  settings: [
    () => ({ text: "설정 변경", own: true, diff: [["백업 시작 시각", "21:30", "02:00"]] }), () => ({ text: "개수 제한 변경", diff: [["백업 파일 최대 보관 개수 제한", "100", "200"]] }),
    () => ({ text: "자동 백업을 꺼짐.", own: true }), () => ({ text: "기록 보관 변경", diff: [["기록 보관", "삭제 안 함", "최근 3년"]] }),
  ],
  binned: [() => ({ text: "휴지통에서 복구", own: true }), () => ({ text: "휴지통에서 완전히 삭제", own: true }), (i) => ({ text: `휴지통 비움 (${1 + (i % 9)}개)` })],
  version: [
    (i) => ({ text: `버전업 성공 ${i + 100} → ${i + 101}`, tone: "ok", kind: "version", facts: [["원래 버전", String(i + 100)], ["새 버전", String(i + 101)]], ms: 25_000 + i * 10 }),
    (i) => ({ text: "버전업 실패 새 버전을 만들지 못함", tone: "failed", kind: "version", facts: [["원래 버전", String(i + 100)], ["새 버전", String(i + 101)]], ms: 12_000 }),
  ],
};
function record(of: ListId, i: number, pc: string, time: number): Done {
  const words = WORDS[of]!, { text, tone = "did", own, kind, diff, facts, size, ms } = words[i % words.length](i), at = new Date(time).toISOString(), id = `${OURS}record-${of}-${i + 1}`;
  const count = w.jobs.on(pc), job = own && count ? cardAt(pc, i % Math.min(count, 100)) : undefined, by = `가상 회원 ${1 + (i % PEOPLE)}`;
  const act: Kept = { id, job: job?.id ?? "", name: job?.name ?? "가상 프로그램", text, tone, by, at, ...(kind && { kind }), ...(diff && { diff }), ...(facts && { facts }), ...(size && { size }), ...(ms && { ms }) }, kinds = kindsOf(act);
  // As recOf() in records-read.ts makes it of a real one.
  return { pc, at: time, act, rec: { id, kinds, at, ...(tone !== "did" && kind && { end: tone }), name: act.name, card: !!job, type: job?.type, text, by, facts, size, ms, diff: kinds.includes("settings") ? diffOf(act) : undefined } };
}
let near: { of: object; pc: string; all: { id: string; name: string; type: Rec["type"] }[] } | undefined;
function cardAt(pc: string, i: number) {
  if (near?.of !== w.jobs || near.pc !== pc) near = { of: w.jobs, pc, all: cardsOn(pc).slice(0, 100).map(({ id, name, type }) => ({ id, name, type })) };
  return near.all[i % near.all.length];
}

export const recordsOn = (pc: string) => w.others.done.filter((one) => one.pc === pc);
export function activity(after?: string) {
  const all = w.others.done, from = all.findIndex(({ act }) => act.id === after) + 1;
  return { acts: all.slice(from, from + PAGE).map(({ act }) => act), more: all.length > from + PAGE, remaining: Math.max(0, all.length - from - PAGE) };
}

// ---- What is pressed

export const forgetPc = (pc: string) => { const { others } = w; others.trash = others.trash.filter((t) => t.pc !== pc); others.done = others.done.filter((one) => one.pc !== pc); others.rev++; };
export function emptyTrash(pc: string) { w.others.trash = w.others.trash.filter((t) => t.pc !== pc); changed(pc); }

// Undefined: it asked for something else.
export function pressed(path: string, method: string, body: Record<string, unknown>): unknown {
  const { others } = w, [, what, id, more] = /^\/api\/(jobs|members|keys|pcs\/join)\/([\w-]+)(?:\/(restore|trash))?$/.exec(path) ?? [];
  if (what === "jobs" && more) {
    const one = others.trash.find((t) => t.id === id);
    if (!one) throw new Error("휴지통에 없는 백업");
    if (pcOf(one.pc)?.online === false) throw new Error("PC와 연결이 끊김");
    others.trash = others.trash.filter((t) => t !== one);
    if (more === "restore") put({ ...card(one.type, one.pc!), name: one.name });
    changed(one.pc);
  } else if (what === "members") {
    const one = others.members.find((m) => m.id === id);
    if (!one) throw new Error("없는 회원");
    if (method === "PUT") {
      if (!LEVELS.includes(body.level as Level)) throw new Error("지원하지 않는 값");
      others.members = others.members.map((m) => (m === one ? { ...m, level: body.level as Level, waits: false } : m));
    } else others.members = others.members.filter((m) => m !== one);
    changed();
  } else if (what === "keys") { others.keys = others.keys.filter((k) => k.id !== id); changed(); }
  else if (what === "pcs/join") { others.bosses = others.bosses.filter((b) => b.id !== id); changed(); }
  else return undefined;
  return { ok: true };
}
