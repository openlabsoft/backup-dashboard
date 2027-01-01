import { tr } from "@/i18n";
import { ask } from "../ask";
import { explainText } from "../explain";
import { may } from "../me";
import { type Load, sendMany } from "../send-many";
import { eggOf, goalAt, inspect, loadOf, prepare, swiftly } from "./moves";
import { goFree } from "./outside";
import { during, follow, isMark, lastStep, marksAt, nameIn, parentOf, real, replaceLast, type Step, useSteps, type Went } from "./steps";

// Takes back what was done last: moving, another name, a new folder. Everything goes the way that it goes by hand, so that nobody can do more with it than without.
// Before that each of them is looked at: what was changed or taken away meanwhile stays, and nothing is ever put over what lies at the old place now.
export const OFF = '맨 위의 "저장소 아닌 폴더 편집"을 켜야 가능';
const CHANGED = "그 사이에 파일이 바뀜", GONE = "그 사이에 옮겼거나 삭제함", STANDS = "원래 자리에 같은 이름의 파일이 있음";
const TEXT = { move: "이동 되돌리기", rename: "이름 바꾸기 되돌리기", folder: "새 폴더 되돌리기" };

// text: what would go back now, and how much of it; why: why nothing can.
export function useUndo(edit: boolean) {
  const { steps, why, busy } = useSteps(), step = steps.at(-1), free = !!step && (step.kind === "rename" ? step.free : step.kind === "move" && step.free.length > 0);
  const count = step?.kind === "move" ? step.files.length + step.folders.length + step.free.length : 0;
  return {
    text: !step ? "되돌리기" : step.kind === "move" && count < step.of ? `이동 ${step.of}개 중 ${count}개 되돌리기` : TEXT[step.kind],
    why: busy ? "진행 중. 끝난 뒤 가능" : !step ? why : !may("delete") ? "삭제 권한 없음" : free && !edit ? OFF : "",
  };
}

const say = (...lines: string[]) => explainText(document.body, lines.join("\n"), 4000, 460);
const shown = (names: string[]) => names.slice(0, 2).join(", ") + (names.length > 2 ? " …" : "");
// Says for each reason which ones stay.
const tell = (bad: Map<string, string>) => say(tr(`${bad.size}개는 되돌리지 않음`), ...[...Map.groupBy(bad, ([, why]) => why)].map(([why, its]) => `${tr(why)}: ${shown(its.map(([now]) => nameIn(now)))}`));
// What is not as it was left, by where it lies now.
async function against(pc: string, all: Went[]) {
  const { marks } = await marksAt(pc, [...all.map((one) => one.now), ...all.map((one) => one.was)]), bad = new Map<string, string>();
  for (const [i, { now, mark }] of all.entries()) {
    const its = marks[i], there = marks[all.length + i];
    // The same name in other letters is the same file.
    const why = its !== mark ? (its ? CHANGED : GONE) : !there || there === mark ? "" : isMark(there) ? STANDS : "원래 자리를 확인할 수 없음";
    if (why) bad.set(now, why);
  }
  return bad;
}

async function goBack(step: Step & { kind: "move" }, pcName: string, changed: () => void) {
  const { pc, title } = step, all = [...step.files, ...step.folders, ...step.free], bad = await against(pc, all), good = <T extends Went>(some: T[]) => some.filter((one) => !bad.has(one.now));
  const files = good(step.files), loads: Load[] = [], party = (some: Went[]) => ({ pc, home: "", title, entries: some.map(({ now }) => ({ path: now })) });
  if (files.length) {
    const entries = new Map((await inspect(party(files))).items.map(({ entry }) => [real(entry.path), entry])), goals = new Map<string, Awaited<ReturnType<typeof goalAt>>>();
    for (const { now, was, place, top: path, rel } of files) {
      const entry = entries.get(real(now));
      if (!entry?.file) { bad.set(now, CHANGED); continue; }
      if (place) { loads.push({ egg: eggOf(pc, entry), to: { pc, depot: "", back: { place, was }, cloud: false, title } }); continue; }
      try {
        const goal = goals.get(path) ?? await goalAt({ pc, path }), { load, why } = loadOf({ entry, rel }, { items: [], folders: [], goal }, pc, { pc, path });
        goals.set(path, goal);
        if (load) loads.push({ ...load, to: { ...load.to, title } }); else bad.set(now, why);
      } catch (e) { bad.set(now, (e as Error).message); }
    }
  }
  for (const one of good(step.folders)) {
    const to = { pc, path: parentOf(one.was) };
    try {
      const { folders: [folder] } = await prepare(party([one]), to);
      if (folder?.swift) await swiftly([folder], to, title); else bad.set(one.now, folder?.no.move || STANDS);
    } catch (e) { bad.set(one.now, (e as Error).message); }
    changed();
  }
  for (const [to, some] of Map.groupBy(good(step.free), (one) => parentOf(one.was))) await goFree(pc, { act: "move", paths: some.map((one) => one.now), to }, { title: nameIn(to) || to, pcName, plain: true }, changed);
  if (loads.length) await sendMany(loads, "move", changed);

  // What is back cannot go back once more. The rest can be tried again.
  const { marks } = await marksAt(pc, [...all.map((one) => one.now), ...all.map((one) => one.was)]), still = new Set<Went>(all.filter((one, i) => marks[i] === one.mark || bad.has(one.now))), rest = <T extends Went>(some: T[]) => some.filter((one) => still.has(one));
  if (!rest(step.files).length && step.made.length) await ask("/api/explore/undo/sweep", "POST", { folders: step.made }, pc).catch(() => { /* an empty folder stays */ });
  replaceLast(still.size ? { ...step, files: rest(step.files), folders: rest(step.folders), free: rest(step.free) } : undefined);
  follow(all.flatMap((one, i) => { const mark = marks[all.length + i]; return !still.has(one) && one.old && isMark(mark) ? [{ path: one.was, old: one.old, mark }] : []; }));
  if (bad.size) tell(bad);
}

let going = false;
export async function undo({ pcName, refresh }: { pcName: (pc: string) => string; refresh: () => void }) {
  const step = lastStep();
  if (!step || going) return;
  going = true;
  try {
    await during(async () => {
      if (step.kind === "move") return goBack(step, pcName(step.pc), refresh);
      const { pc, name, it } = step;
      if (step.kind === "folder") await ask("/api/explore/undo/folder", "POST", { path: it.now, mark: it.mark }, pc);
      else {
        const [why] = (await against(pc, [step.it])).values();
        if (why) throw new Error(why);
        await ask(step.free ? "/api/explore/free/rename" : "/api/explore/rename", "POST", { path: it.now, name, ...(step.free && { edit: true }) }, pc);
      }
      replaceLast();
      say(`${tr(step.kind === "folder" ? "새 폴더 되돌림" : "이름 되돌림")}: ${name}`);
    });
  } catch (e) { say(tr("되돌리지 않음"), tr((e as Error).message) + (step.kind === "move" ? "" : `: ${step.kind === "folder" ? step.name : nameIn(step.it.now)}`)); } finally { going = false; }
  refresh();
}
