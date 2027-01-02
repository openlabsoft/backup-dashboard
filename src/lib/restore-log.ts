import fs from "node:fs/promises";
import path from "node:path";
import type { At } from "./file-marks";
import type { RestoreRecord } from "./restore-types";
import { addAct, dataDir, update } from "./store";
import { finishedAt } from "./test-selection";

// Every restore there was, one line each, on this PC only. Taking a record away never touches a file that was restored, nor the old folder.
const home = path.join(dataDir, "history"), file = path.join(home, "restores.jsonl");
const mark = path.join(home, "restore-now.json"); // the one that is under way: still there after the program was cut off
const MOST = 1000; // told to a page

// One original folder. from: where the unpacked one lies until then.
export type Put = { at: string; from: string; old?: string };
// What has to be tidied up or brought to its end when the program is cut off. work: the folder that it made itself beside the original; more: the same beside originals on other drives; putting: from here on the originals are exchanged; locked: the backup that was locked only meanwhile.
// ids: what the system knows each of those folders by. Their names are easily guessed, so one that somebody made since is told apart by that.
export type Under = { record: RestoreRecord; work?: string; more?: string[]; ids?: Record<string, string>; puts?: Put[]; putting?: boolean; locked?: At[] };

const parse = (text: string) => text.split("\n").flatMap((line) => { try { return [JSON.parse(line) as RestoreRecord]; } catch { return []; } }); // empty, or cut short by a power loss
const all = () => fs.readFile(file, "utf8").then(parse, (e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return []; throw new Error(`복원 기록을 읽을 수 없음. (${e.code})`); });

let line: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const mine = line.then(work); line = mine.catch(() => {}); return mine; };
async function write(records: RestoreRecord[]) {
  await fs.mkdir(home, { recursive: true });
  await fs.writeFile(`${file}.new`, records.map((r) => `${JSON.stringify(r)}\n`).join(""));
  await fs.rename(`${file}.new`, file);
}

// Newest first.
export const readRestores = async () => (await inTurn(all)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, MOST);
export const addRestore = (record: RestoreRecord) => inTurn(async () => write([...(await all()).filter((r) => r.id !== record.id), record]));

// until: when the last one ended that was shown to the person who asked for it.
export async function clearRestores({ card, result, until }: Record<string, unknown>) {
  if (typeof card !== "string" || typeof result !== "string" || !["", "ok", "failed", "stopped"].includes(result) || typeof until !== "number" || !Number.isSafeInteger(until)) throw new Error("삭제 대상 확인 불가");
  const gone = await inTurn(async () => {
    const records = await all(), stays = records.filter((r) => (card && r.job !== card) || (result && r.result !== result) || finishedAt(r) > until);
    if (stays.length < records.length) await write(stays);
    return records.length - stays.length;
  });
  if (gone) await update((d) => addAct(d, null, `복원 기록 ${gone}개 삭제됨`, "did", undefined, { kind: "drill" }));
  return { gone };
}

// One after the other, or an older one could be written last.
let marking: Promise<unknown> = Promise.resolve();
export function markRestore(under: Under | null): Promise<unknown> {
  const text = under && JSON.stringify({ record: under.record, work: under.work, more: under.more, ids: under.ids, puts: under.puts, putting: under.putting, locked: under.locked });
  return (marking = marking.catch(() => {}).then(async () => {
    if (!text) return fs.rm(mark, { force: true });
    await fs.mkdir(home, { recursive: true });
    await fs.writeFile(`${mark}.new`, text);
    await fs.rename(`${mark}.new`, mark);
  }));
}
export const markedRestore = () => fs.readFile(mark, "utf8").then((text) => JSON.parse(text) as Under, () => null);