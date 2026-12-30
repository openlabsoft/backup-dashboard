import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { addAct, dataDir, read, update } from "./store";
import type { DrillRecord } from "./types";

// Every restore drill there was, one line each, on this PC only. Nothing is ever taken out by the program: also not when the backup itself is gone.
const home = path.join(dataDir, "history");
const file = path.join(home, "drills.jsonl");
const mark = path.join(home, "drill-now.json"); // the one that is under way: still there after the program was cut off
const PAGE = 2000; // as many go in one answer; the page asks again for older ones

const missing = (e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return ""; throw new Error(`테스트 기록을 읽을 수 없음. (${e.code})`); };
const lines = (text: string) => text.split("\n").flatMap((line) => { try { const r = JSON.parse(line) as DrillRecord; return [r.message === "훈련 중단 누름" ? { ...r, message: "직접 중단" } : r]; } catch { return []; } }); // caught: empty, or cut short by a power loss. The message: what it was called up to version 455

// Newest first.
export const readDrills = async () => lines(await fs.readFile(file, "utf8").catch(missing)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
// The log tab, file checks and cleanup still need the original entries.
export async function history(removed: string[] = []) {
  const gone = new Set(removed);
  const records = (await readDrills()).filter((r) => !gone.has(r.id));
  const revision = createHash("sha256").update(JSON.stringify(records.map((r) => r.id))).digest("hex");
  return { records, revision };
}

export async function drillPage(from: number, tests = false) {
  const { records, revision } = tests ? await history((await read()).removedTests) : { records: await readDrills(), revision: undefined };
  return { records: records.slice(from, from + PAGE), more: records.length > from + PAGE, revision };
}

export type TestCut = { pc: string; card: string; result: string; until: number; pending?: boolean };
export function validFilter(card: unknown, result: unknown) {
  return typeof card === "string" && typeof result === "string" && ["", "ok", "failed", "skipped", "stopped"].includes(result);
}
export const matchesTest = (r: DrillRecord, { card, result }: Pick<TestCut, "card" | "result">) =>
  (!card || r.job === card) && (!result || r.result === result);
// The recorded date is the start. A test still running at deletion must survive.
export const covered = (r: DrillRecord, cuts: TestCut[]) =>
  cuts.some((cut) => matchesTest(r, cut) && Date.parse(r.at) + (r.durationMs || 0) <= cut.until);

// A retry is harmless, even after new tests have completed on this PC.
export function applyCuts(cuts: TestCut[]) {
  if (!Array.isArray(cuts) || !cuts.length || cuts.some((c) => !c || !validFilter(c.card, c.result) || !Number.isSafeInteger(c.until) || c.until <= 0)) throw new Error("삭제 대상 확인 불가");
  return update(async (data) => {
    const active = await markedDrill();
    const ids = (await history(data.removedTests)).records.filter((r) => r.id !== active?.id && covered(r, cuts)).map((r) => r.id);
    if (ids.length) (data.removedTests ??= []).push(...ids);
    return { gone: ids.length };
  });
}

export function clearTests(body: Record<string, unknown>) {
  return update(async (data) => {
    const { card, result, count, revision } = body ?? {};
    const invalid = "삭제 대상 확인 불가";
    if (!validFilter(card, result)) throw new Error(invalid);
    const current = await history(data.removedTests);
    if (revision !== current.revision) throw new Error(invalid);
    const active = await markedDrill();
    const ids = current.records.filter((r) => (!card || r.job === card) && (!result || r.result === result)).map((r) => r.id);
    if (!ids.length || ids.length !== count || new Set(ids).size !== count || ids.some((id) => !id || id === active?.id)) throw new Error(invalid);
    data.removedTests = [...(data.removedTests ?? []), ...ids];
    addAct(data, null, `테스트 기록 ${ids.length}개 삭제됨`, "did", undefined, { kind: "drill" });
    return { gone: ids.length };
  });
}

let cut: boolean | undefined; // whether the last line has no end: looked at once
export async function addDrill(record: DrillRecord) {
  await fs.mkdir(home, { recursive: true });
  cut ??= await fs.readFile(file, "utf8").then((text) => !!text && !text.endsWith("\n"), () => false);
  await fs.appendFile(file, `${cut ? "\n" : ""}${JSON.stringify(record)}\n`);
  cut = false;
}

export async function markDrill(record: DrillRecord | null) {
  if (!record) return fs.rm(mark, { force: true });
  await fs.mkdir(home, { recursive: true });
  await fs.writeFile(mark, JSON.stringify(record));
}
export const markedDrill = () => fs.readFile(mark, "utf8").then((text) => JSON.parse(text) as DrillRecord, () => null);
