import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { INSIDE, isChanged } from "./chain";
import { inOrder } from "./disk-files";
import { find, type Side, sideAt } from "./explore";
import type { ExploreInside } from "./explore-types";
import { TOLD } from "./extra";
import { indexOf, isShelf, type Shelf } from "./zip-index";

// How many files are in a backup, and of which kinds, for the bubble of its egg. Of a zip the list at its end is enough, a folder is gone through by its names.
type Work = { asked: number; seen: number; stop: AbortController; done?: ExploreInside; wrong?: Error; end: Promise<void> };
const WAIT = 2500, LEFT = 30_000, KEEP = 10 * 60_000, WORKS = 50, MOST = 1_500_000, KINDS = 20;

async function count(side: Side, work: Work): Promise<ExploreInside> {
  const { signal } = work.stop, kinds = new Map<string, number>();
  const put = (way: string) => {
    if (way === TOLD || (isChanged(side.entry.name) && way.startsWith(`${INSIDE}/`))) return; // it is written by the dashboard
    if (++work.seen > MOST) throw new Error("파일이 너무 많음");
    const kind = path.posix.extname(way).slice(1).toLowerCase();
    if (/^[^\s,()]{1,12}$/.test(kind)) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  };
  if (side.pack) {
    const wave: [string, Shelf][] = [["", (await indexOf(side.pack.mark, side.pack.bits)).top]];
    let n = 0;
    for (let now = wave.pop(); now; now = wave.pop()) for (const [name, its] of now[1].in) {
      if (isShelf(its)) wave.push([`${now[0]}${name}/`, its]); else put(now[0] + name);
      if (++n % 20_000 === 0) { await new Promise((go) => setImmediate(go)); signal.throwIfAborted(); }
    }
  } else if (side.folder) {
    const top = side.folder, wave = [""];
    while (wave.length) {
      // One that cannot be read would leave a number that is too small.
      await inOrder(wave.splice(0, 16), async (dir) => {
        const all: Dirent[] = await fs.readdir(path.join(top, dir), { withFileTypes: true });
        for (const one of all) if (one.isDirectory()) wave.push(`${dir}${one.name}/`); else put(dir + one.name);
      });
      signal.throwIfAborted();
    }
  } else await side.walk!(put, signal);
  const all = [...kinds].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([kind]) => kind);
  return { files: work.seen, kinds: all.slice(0, KINDS), ...(all.length > KINDS && { more: true as const }) };
}

// A big folder or a slow cloud can take longer than somebody waits for one answer: what is asked again goes on with the same work.
const works = new Map<string, Work>();
function tidy() {
  for (const [id, one] of works) if (Date.now() - one.asked > (one.done ? KEEP : LEFT)) { one.stop.abort(); works.delete(id); }
  for (const [id, one] of [...works].filter((it) => it[1].done).slice(0, -WORKS)) { one.stop.abort(); works.delete(id); }
}
// body: what find() takes. seen: it is not through yet.
export async function insideOf(body: Record<string, unknown>, whole: boolean): Promise<ExploreInside | { seen: number }> {
  const { entry } = await find(body, whole);
  if (!entry) throw new Error("백업 파일이 저장 위치에 없음");
  const id = JSON.stringify([entry.path, entry.bytes, entry.at, whole]);
  let work = works.get(id);
  if (!work) {
    const mine: Work = work = { asked: Date.now(), seen: 0, stop: new AbortController(), end: Promise.resolve() };
    mine.end = sideAt(entry.path, whole).then((side) => count(side, mine)).then((done) => { mine.done = done; }, (e: Error) => { mine.wrong = e; });
    works.set(id, mine);
    const timer = setInterval(() => { tidy(); if (works.get(id) !== mine) clearInterval(timer); }, 5000);
    timer.unref();
  }
  work.asked = Date.now();
  await Promise.race([work.end, new Promise((done) => { setTimeout(done, WAIT).unref(); })]);
  work.asked = Date.now();
  if (work.wrong) { works.delete(id); throw work.wrong; }
  return work.done ?? { seen: work.seen };
}
