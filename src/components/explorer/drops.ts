import type { ExploreEntry, PutCheck, PutEnd, PutState, PutWish } from "@/lib/explore-types";
import { tr } from "@/i18n";
import { Unreachable } from "../ask";
import { drawMany } from "../transfers";
import { askFree } from "./outside";
import { during, shut } from "./steps";

// Files and folders that come from the desktop or the explorer of Windows: what was dropped, and sending it in parts into the folder that is open, see lib/explore-put.ts.
const PART = 2304 * 1024; // a multiple of 3, so that its text has no end in between
const MOST = 10_000, LANES = 3, TRIES = 6;
export type One = { dir: number; name: string; file: File };
export type Dropped = { dirs: string[]; files: One[]; tops: ExploreEntry[] }; // dirs: each after the one it lies in, the first is the open folder itself; tops: what was taken with the mouse

const entryOf = (name: string, folder: boolean, bytes: number | null): ExploreEntry => ({ path: name, name, folder, bytes, at: null });
const fileOf = (one: FileSystemFileEntry) => new Promise<File>((done, no) => one.file(done, () => no(new Error(tr("파일을 읽을 수 없음")))));
// To be called while the drop goes on: afterwards the browser no longer tells what it was. The folders are gone through later.
export function takeDrop(data: DataTransfer): () => Promise<Dropped> {
  const all = [...data.items].filter((one) => one.kind === "file").map((one) => ({ entry: one.webkitGetAsEntry(), file: one.getAsFile() }));
  return async () => {
    const its: Dropped = { dirs: [""], files: [], tops: [] }, full = () => { if (its.files.length > MOST || its.dirs.length > MOST) throw new Error(`한 번에 ${MOST}개까지 가능`); };
    const into = async (from: FileSystemDirectoryEntry, way: string) => {
      const dir = its.dirs.push(way) - 1, reader = from.createReader();
      full();
      for (;;) { // it gives some at a time
        const some = await new Promise<FileSystemEntry[]>((done, no) => reader.readEntries(done, () => no(new Error(tr("폴더를 읽을 수 없음")))));
        if (!some.length) return;
        its.files.push(...(await Promise.all(some.filter((one) => one.isFile).map((one) => fileOf(one as FileSystemFileEntry)))).map((file) => ({ dir, name: file.name, file })));
        full();
        for (const one of some) if (one.isDirectory) await into(one as FileSystemDirectoryEntry, `${way}/${one.name}`);
      }
    };
    for (const { entry, file } of all) {
      if (entry?.isDirectory) {
        its.tops.push(entryOf(entry.name, true, null));
        await into(entry as FileSystemDirectoryEntry, entry.name);
      } else if (file) {
        its.tops.push(entryOf(file.name, false, file.size));
        its.files.push({ dir: 0, name: file.name, file });
      }
    }
    full();
    if (!its.tops.length) throw new Error("넣을 파일 없음");
    return its;
  };
}

const wish = (to: string, { dirs }: Dropped, files: One[]): PutWish => ({ to, dirs, files: files.map(({ dir, name, file }) => [dir, name, file.size, file.lastModified]) });
export const checkDrop = (pc: string, to: string, its: Dropped) => askFree<PutCheck>(pc, "put/check", wish(to, its, its.files));
export const sizeOf = (some: One[]) => some.reduce((n, { file }) => n + file.size, 0);

const textOf = (part: Blob) => new Promise<string>((done, no) => {
  const reader = new FileReader();
  reader.onload = () => done((reader.result as string).replace(/^[^,]*,?/, ""));
  reader.onerror = () => no(reader.error);
  reader.readAsDataURL(part);
});
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const leaving = (e: BeforeUnloadEvent) => e.preventDefault(); // the browser asks whether the page is to be left
let turns = 0, going = 0;

// files: those that are to go. over: what is there by the same name is overwritten; skipped: that many stay out because of it; title: of the folder.
export const sendDrop = (pc: string, to: string, its: Dropped, files: One[], { over, skipped, title }: { over: boolean; skipped: number; title: string }, changed: () => void) => during(async () => {
  const id = `put ${++turns}`, of = files.length || its.dirs.length - 1, whole = sizeOf(files), whys = new Set<string>(), sent = files.map(() => 0);
  let task = "", ended = 0, failed = 0, stopped = false, lost = "", result: PutEnd | undefined, drawn = 0;
  const fail = (why: string) => { failed++; if (whys.size < 5) whys.add(why); };
  const draw = (end?: { good: boolean; text: string }) => {
    if (!end && Date.now() - drawn < 100) return;
    drawn = Date.now();
    drawMany(id, { kind: "put", to: title, waiting: false, nth: Math.min(of, ended + 1), of, share: end ? 1 : whole ? sent.reduce((a, b) => a + b, 0) / whole : ended / of, ...(end && { ended: { ...end, at: new Date().toISOString() } }) }, stop);
  };
  const finish = (stop: boolean) => askFree<PutEnd>(pc, "put/end", { id: task, stop });
  const stop = async () => { stopped = true; if (task) result = await finish(true).catch(() => result); };
  const close = () => { if (task) void fetch(pc ? `/api/pc/${pc}/api/explore/free/put/end` : "/api/explore/free/put/end", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ id: task, stop: true, edit: true }) }); };
  const quits = () => stopped || !!lost;
  // Again when the line was gone for a moment: the program knows how far it is.
  const ask = async (n: number, body: object): Promise<PutState> => {
    for (let left = TRIES, wait = 1000; ; wait = Math.min(wait * 2, 15_000)) {
      try { return await askFree<PutState>(pc, "put/part", { id: task, n, ...body }); } catch (e) {
        if (quits() || !(e instanceof Unreachable) || !--left) throw e;
        await pause(wait);
      }
    }
  };
  const send = async (n: number) => {
    const { file } = files[n];
    for (let at = 0; !quits();) {
      let data: string;
      try { data = await textOf(file.slice(at, at + PART)); } catch { await ask(n, { drop: true }); return fail(tr("파일을 읽을 수 없음")); }
      let state = await ask(n, { at, data });
      while (state.busy && !quits()) state = await ask(n, {});
      at = state.has;
      sent[n] = state.now ? file.size : at;
      if (quits()) return;
      if (state.now === "failed") return fail(state.why ?? "처리 실패");
      if (state.now) return;
      draw();
    }
  };
  draw();
  addEventListener("pagehide", close);
  if (!going++) addEventListener("beforeunload", leaving);
  try {
    task = (await askFree<{ id: string }>(pc, "put/begin", { ...wish(to, its, files), over })).id;
    if (stopped) await stop();
    const left = files.keys();
    await Promise.all(Array.from({ length: LANES }, async () => {
      for (const n of left) {
        if (quits()) return;
        try { await send(n); } catch (e) { if (!quits()) lost = (e as Error).message; return; }
        ended++;
        draw();
      }
    }));
    if (!stopped) result = await finish(!!lost);
  } catch (e) { if (!stopped) lost ||= (e as Error).message; }
  removeEventListener("pagehide", close);
  if (!--going) removeEventListener("beforeunload", leaving);
  const { done = 0, replaced = 0, skipped: late = 0, folders = 0 } = result ?? {};
  if (lost) { failed = files.length - done - replaced - late; whys.add(lost); }
  for (const why of result?.whys ?? []) whys.add(why);
  const bad = failed > 0 || whys.size > 0, stay = skipped + late;
  const text = stopped ? "취소됨" : [files.length ? done && `${done}개 넣음` : folders && `폴더 ${folders}개 넣음`, replaced && `${replaced}개 덮어씀`, stay && `${stay}개 이미 있음`, failed > 0 && `${failed}개 실패`].flatMap((one) => (one ? [tr(one)] : [])).join(", ");
  draw({ good: !bad && !stopped, text: (text || tr("실패")) + (whys.size && !stopped ? ` (${[...whys].map(tr).join(", ")})` : "") });
  if (done || replaced || folders) shut("끌어다 넣은 것은 되돌릴 수 없음");
  changed();
});
