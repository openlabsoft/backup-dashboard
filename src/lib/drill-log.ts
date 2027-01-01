import { PAGE } from "./pages";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { markOf, readLines } from "./lines";
import { addAct, dataDir, read, update } from "./store";
import { finishedAt } from "./test-selection";
import type { DrillRecord } from "./types";

// Every restore drill there was, one line each, on this PC only. Nothing is ever taken out by the program: also not when the backup itself is gone.
const home = path.join(dataDir, "history");
const file = path.join(home, "drills.jsonl");
const mark = path.join(home, "drill-now.json"); // the one that is under way: still there after the program was cut off

const missing = (e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return []; throw new Error(`테스트 기록을 읽을 수 없음. (${e.code})`); };
const lines = (text: string) => text.split("\n").flatMap((line) => { try { const r = JSON.parse(line) as DrillRecord; return [r.message === "훈련 중단 누름" ? { ...r, message: "직접 중단" } : r]; } catch { return []; } }); // caught: empty, or cut short by a power loss. The message: what it was called up to version 455

export const ALREADY_TESTED = "이미 테스트한 파일";

export const drillsMark = () => markOf(file);

// Newest first.
export const readDrills = async () => (await readLines(file, lines).catch(missing)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
// The log tab, file checks and cleanup still need the original entries.
async function history(removed: string[] = []) {
  const gone = new Set(removed);
  const records = (await readDrills()).filter((r) => !gone.has(r.id));
  const revision = createHash("sha256").update(JSON.stringify(records.map((r) => r.id))).digest("hex");
  return { records, revision };
}

export const testHistory = async () => history((await read()).removedTests);

export async function drillPage(from: number, tests = false, after?: string) {
  const { records, revision } = tests ? await history((await read()).removedTests) : { records: await readDrills(), revision: undefined };
  return { ...drillRows(records, from, after), revision };
}

export function drillRows(records: DrillRecord[], from: number, after?: string) {
  const start = after ? records.findIndex((r) => r.id === after) + 1 : from;
  const rows = records.slice(start, start + PAGE), more = records.length > start + PAGE;
  return { records: rows, more, ...(more && { next: rows.at(-1)!.id }), ...(after && !start && { again: true }) };
}

export function clearTests(body: Record<string, unknown>, record = true) {
  return update(async (data) => {
    const { card, result, count, revision, until } = body ?? {};
    const invalid = "삭제 대상 확인 불가";
    if (typeof card !== "string" || typeof result !== "string" || !["", "ok", "failed", "skipped", "stopped"].includes(result)) throw new Error(invalid);
    const current = await history(data.removedTests);
    // Earlier dashboards send only a revision. They cannot safely widen a changed selection.
    if (until === undefined ? revision !== current.revision : typeof until !== "number" || !Number.isSafeInteger(until) || until <= 0) throw new Error(invalid);
    const active = await markedDrill();
    const matching = current.records.filter((r) => (!card || r.job === card) && (!result || r.result === result)
      && (typeof until !== "number" || finishedAt(r) <= until));
    if (until === undefined && matching.length !== count) throw new Error(invalid);
    const ids = [...new Set(matching.flatMap((r) => r.id && r.id !== active?.id ? [r.id] : []))];
    if (ids.length) {
      data.removedTests = [...(data.removedTests ?? []), ...ids];
      if (record) addAct(data, null, `테스트 기록 ${ids.length}개 삭제됨`, "did", undefined, { kind: "drill" });
    }
    return { gone: ids.length, active: active?.id };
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
