import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { dataDir } from "./store";

// Puts a finished file or folder in the place of another one that somebody saw and chose to overwrite.
// The one that was there only gets another name until all is well, and a note tells of that: whatever breaks off in between, it gets its name back.
export const CHANGED = "그 사이에 파일이 바뀜. 다시 확인 필요";
const notes = path.join(dataDir, "swaps");
type Note = { work: string; target: string; saved: string; is: string; done?: true }; // is: the new one
const busy = new Set<string>();

// Which file or folder it is, in the state it is in now.
export async function identity(file: string) {
  const s = await fs.lstat(file, { bigint: true });
  if (!s.ino || !(s.isFile() || s.isDirectory())) throw new Error("같은 이름의 다른 파일");
  return [s.dev, s.ino, s.birthtimeNs, s.mtimeNs, s.size].join(":");
}
const missing = (e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; return ""; };
export const markAt = (file: string) => identity(file).catch(missing);
// Windows gives a new file the birth time of the one that had its name just before.
const core = (mark: string) => mark.split(":").filter((_, i) => i !== 2).join(":");

const write = async (file: string, note: Note) => {
  await fs.writeFile(`${file}.tmp`, JSON.stringify(note));
  await fs.rename(`${file}.tmp`, file);
};
const gone = (at: string) => fs.rm(at, { recursive: true, force: true, maxRetries: 3 });

// `mark`: of the one that may be overwritten. `sure`: what has to go well with the new one in its place before the old one is deleted.
export async function swap(work: string, target: string, mark: string, sure?: () => Promise<void>) {
  const id = randomUUID(), file = path.join(notes, `${id}.json`), note: Note = { work, target, saved: `${work}.old`, is: core(await identity(work)) };
  await fs.mkdir(notes, { recursive: true });
  if (await markAt(target) !== mark) throw new Error(CHANGED);
  busy.add(id);
  let away = false, placed = false;
  try {
    await write(file, note);
    try {
      await fs.rename(target, note.saved);
      away = true;
      if (core(await identity(note.saved)) !== core(mark) || await markAt(target)) throw new Error(CHANGED);
      await fs.rename(work, target);
      placed = true;
      await sure?.();
      await write(file, { ...note, done: true });
    } catch (e) {
      if (placed) await fs.rename(target, work);
      if (away) await fs.rename(note.saved, target);
      await gone(file).catch(console.error);
      throw e;
    }
    await gone(note.saved).then(() => gone(file)).catch((e) => console.error("overwritten file not deleted yet", e));
  } finally { busy.delete(id); }
}

// What was cut short: the one that was there gets its name back, unless the new one was whole and in its place already. A disk that is away is looked at the next time.
export async function settleSwaps() {
  for (const name of await fs.readdir(notes).catch(() => [])) {
    const file = path.join(notes, name);
    if (!name.endsWith(".json") || busy.has(name.slice(0, -5))) continue;
    try {
      const { work, target, saved, is, done } = JSON.parse(await fs.readFile(file, "utf8")) as Note;
      if (!(await fs.stat(path.dirname(target)).catch(() => null))) continue;
      const now = await markAt(target);
      if (await markAt(saved)) {
        if (now && core(now) !== is) continue; // somebody else put a file there: nothing is touched
        if (done && now) await gone(saved);
        else {
          if (now) await fs.rename(target, work);
          await fs.rename(saved, target);
        }
      }
      await gone(work);
      await gone(file);
    } catch (e) { console.error("overwriting not settled", name, (e as Error).message); }
  }
}
