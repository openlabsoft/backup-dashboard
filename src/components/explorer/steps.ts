import { useSyncExternalStore } from "react";
import type { ExploreEntry, ExploreFile, ExploreMarks } from "@/lib/explore-types";
import { ask } from "../ask";

// What was just done in the explorer, as far as it can be undone, see undo.ts. Only this page knows it, and only until it is closed.
// Nothing is taken for done because it was asked for: what there is before and after it tells. mark: which file or folder came to lie there, and in what state; old: the same of where it was.
export type Went = { was: string; now: string; mark: string; old?: string };
// place: the place of the backup that it lay in, where nothing else can be put. top: the folder that it was chosen in, and rel the folders below that.
export type WentFile = Went & { place?: string; top: string; rel: string };
export type Step = { pc: string; title: string } & (
  | { kind: "move"; files: WentFile[]; folders: Went[]; free: Went[]; made: { path: string; mark: string }[]; of: number } // folders: those that only got another path; free: outside of the stores; made: came to be for the files; of: how many there were, with those that cannot go back
  | { kind: "rename"; it: Went; name: string; free: boolean }
  | { kind: "folder"; it: { now: string; mark: string }; name: string }
);
const MOST = 20;
export const NOTHING = "되돌릴 것 없음", OVER = "덮어쓴 파일은 되돌릴 수 없음", FAR = "클라우드나 다른 PC로 옮긴 것은 되돌릴 수 없음", COPIED = "복사한 것은 되돌릴 수 없음", DELETED = "삭제한 것은 되돌릴 수 없음", LOST = "방금 한 이동은 되돌릴 수 없음";
type State = { steps: Step[]; why: string; busy: number }; // why: nothing can be undone; busy: how much is still going on
let state: State = { steps: [], why: NOTHING, busy: 0 };
const listeners = new Set<() => void>();
const put = (next: Partial<State>) => { state = { ...state, ...next }; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useSteps = () => useSyncExternalStore(subscribe, () => state);
export const lastStep = () => state.steps.at(-1);

const keep = (step: Step) => put({ steps: [...state.steps, step].slice(-MOST) });
// What came before it cannot be undone any more either: otherwise that would go back instead of this.
export const shut = (why: string) => put({ steps: [], why });
export const replaceLast = (step?: Step) => put({ steps: [...state.steps.slice(0, -1), ...(step ? [step] : [])], why: NOTHING });
// What went to another disk and came back is another file there, and the steps before that one know the old one.
export const real = (raw: string) => raw.replace(/^at:[^|]*\|/, "").toLowerCase();
export function follow(back: { path: string; old: string; mark: string }[]) {
  const all = new Map(back.map((one) => [`${one.old} ${real(one.path)}`, one.mark])), turn = <T extends { now: string; mark: string }>(it: T): T => ({ ...it, mark: all.get(`${it.mark} ${real(it.now)}`) ?? it.mark });
  put({ steps: state.steps.map((step): Step => (step.kind === "move" ? { ...step, files: step.files.map(turn), folders: step.folders.map(turn), free: step.free.map(turn) } : step.kind === "rename" ? { ...step, it: turn(step.it) } : { ...step, it: turn(step.it) })) });
}
// While something goes on nothing is undone.
export async function during<T>(work: () => Promise<T>): Promise<T> {
  put({ busy: state.busy + 1 });
  try { return await work(); } finally { put({ busy: state.busy - 1 }); }
}

// ---- Paths, which are only taken apart here to know the folder around something ----
const cut = (raw: string) => { const at = Math.max(raw.lastIndexOf("/"), raw.lastIndexOf("\\")); return { at, sign: raw[at] ?? "/" }; };
export const nameIn = (raw: string) => raw.slice(cut(raw).at + 1);
export function parentOf(raw: string) { const { at, sign } = cut(raw), up = raw.slice(0, at); return /^(at:[^|]*\|)?([a-z]:)?$/i.test(up) ? up + sign : up; }
const inFolder = (dir: string, name: string) => { const { sign } = cut(dir); return dir.endsWith(sign) ? dir + name : dir + sign + name; };

// ---- What there is ----
const PART = 2000;
export async function marksAt(pc: string, paths: string[], files: { job: string; name: string }[] = []): Promise<ExploreMarks> {
  const all: ExploreMarks = { marks: [], lies: [] };
  for (let i = 0; i < Math.max(paths.length, files.length); i += PART) {
    const { marks, lies } = await ask<ExploreMarks>("/api/explore/undo/marks", "POST", { paths: paths.slice(i, i + PART), files: files.slice(i, i + PART) }, pc);
    all.marks.push(...marks);
    all.lies.push(...lies);
  }
  return all;
}
export const isMark = (mark = "") => !!mark && mark !== "?";

type Sent = { entry: ExploreEntry; rel?: string; of?: string; over?: boolean };
const askOf = (file: ExploreFile) => ({ job: file.card.id, name: file.name });
// Looks before something is moved, and gives back what looks again afterwards and keeps it. to: the folder, where that is known; far: into a cloud or to another PC.
export async function trace({ pc, title, files = [], folders = [], free = [], tops = [], to, far }: { pc: string; title: string; files?: Sent[]; folders?: string[]; free?: string[]; tops?: string[]; to?: string; far?: boolean }) {
  const known = !far && to !== undefined, plain = known ? [...folders, ...free] : [], goals = plain.map((one) => inFolder(to!, nameIn(one))), news = known ? tops.map((one) => inFolder(to, nameIn(one))) : [], spots = [...goals, ...news];
  const mine = far ? [] : files.filter(({ entry: { file, path }, over }) => file && !file.guest && !over && !path.startsWith("cloud:")), asked = mine.map(({ entry }) => askOf(entry.file!));
  const sources = [...plain, ...mine.map((one) => one.entry.path)], before = await marksAt(pc, [...spots, ...sources], asked).catch(() => undefined);
  return async () => {
    const all = [...folders, ...free, ...files.map((one) => one.entry.path)];
    const after = before && await marksAt(pc, [...spots, ...sources], asked).catch(() => undefined);
    if (!after) return shut(LOST);
    const came = mine.map((_, i) => { const some = after.lies[i].filter((one) => !before.lies[i].includes(one)); return some.length === 1 ? some[0] : ""; }), marks = (await marksAt(pc, came).catch(() => undefined))?.marks ?? [];
    const went = plain.map((was, i): Went[] => (before.marks[i] === "" && isMark(after.marks[i]) && after.marks[spots.length + i] === "" ? [{ was, now: goals[i], mark: after.marks[i], old: before.marks[spots.length + i] }] : []));
    const step: Step = {
      kind: "move", pc, title, of: all.length, folders: went.slice(0, folders.length).flat(), free: went.slice(folders.length).flat(),
      files: mine.flatMap(({ entry: { path, file }, rel = "", of }, i): WentFile[] => (came[i] && isMark(marks[i]) && after.marks[spots.length + plain.length + i] === "" ? [{ was: path, now: came[i], mark: marks[i], old: before.marks[spots.length + plain.length + i], top: parentOf(of ?? path), rel, ...(!file!.copy && { place: file!.place }) }] : [])),
      made: news.flatMap((path, i) => { const at = goals.length + i, mark = after.marks[at]; return before.marks[at] === "" && isMark(mark) ? [{ path, mark }] : []; }),
    };
    if (step.files.length || step.folders.length || step.free.length) return keep(step);
    // Either nothing went at all, or it cannot go back.
    const gone = far || (await marksAt(pc, all).catch(() => undefined))?.marks.some((mark) => !mark);
    if (gone) shut(far ? FAR : files.some((one) => one.over) || before.marks.slice(0, goals.length).some(isMark) ? OVER : LOST);
  };
}
// The same of one thing that got another name, and of a new folder.
const markAt = async (pc: string, path: string) => (await marksAt(pc, [path]).catch(() => undefined))?.marks[0];
export async function named(pc: string, was: string, now: string, free: boolean) {
  const mark = await markAt(pc, now);
  if (mark && isMark(mark)) keep({ kind: "rename", pc, title: "", it: { was, now, mark }, name: nameIn(was), free }); else shut("방금 바꾼 이름은 되돌릴 수 없음");
}
export async function made(pc: string, path: string, name: string) {
  const mark = await markAt(pc, path);
  if (mark && isMark(mark)) keep({ kind: "folder", pc, title: "", it: { now: path, mark }, name }); else shut("방금 만든 폴더는 되돌릴 수 없음");
}
