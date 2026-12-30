import fs from "node:fs/promises";
import path from "node:path";
import { dataDir } from "./store";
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
export async function drillPage(from: number) {
  const all = await readDrills();
  return { records: all.slice(from, from + PAGE), more: all.length > from + PAGE };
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
