import { PAGE } from "./pages";
import { createHash } from "node:crypto";
import os from "node:os";
import { actor, as } from "./actor";
import { TransferResult } from "./transfer-result";
import { FIXED } from "./fixed";
import { log, mask } from "./log";
import { type Accept, there, type There, abort, accept, closeOut, finish, leave, LOST, type Name, namesOf, type Offer, offer, readPiece, stepOf, takeNames, writePiece } from "./parcels";
import type { Standing } from "./disk-moves";
import { follow, placeTitle } from "./operations";
import { stateOf, through } from "./pcs";
import { addAct, read, shared, update } from "./store";
import type { Shipment } from "./news";
import type { Copying, Job, Level } from "./types";

// Copies or moves one backup file to a copy store that another PC has, or that is a cloud, whichever PC it lies on. It is done by the PC that was asked, which looks after both:
// it takes a piece from the one and hands it to the other over the lines that are there anyway. Two PCs never talk to each other by themselves, and what goes through here is never written down here.
// Backups come first: while one runs on either side it waits between two pieces. A line that breaks off is waited for, and it goes on with the piece it was at.
export type Wish = { id: string; from: string; name: string; pc: string; to: string; depot: string; over?: string }; // pc: where it lies; to: whose store. Empty: this one. over: the mark of what is there and may be overwritten, see shipThere
type Going = Copying & { job: string; stop: AbortController; final: boolean };
// Only active deliveries and their last frame go to the dashboard, never the parcel or its credentials.
const visible = new Map<string, Omit<Shipment, "copying">>();
export const shipments = (): Shipment[] => Array.from(visible.values(), (item) => ({ ...item, copying: shipView(item.id)! }));
const starting = new Set<string>();
const all = new Map<string, Going>(); // by the backup
let queue: Promise<unknown> = Promise.resolve();

export const shippingCard = (id: string) => starting.has(id) || (all.has(id) && !all.get(id)!.ended);
export const shipping = () => starting.size > 0 || [...all.values()].some((one) => !one.ended);
export const shipView = (id: string): Copying | null => {
  const one = all.get(id);
  return one ? { file: one.file, from: one.from, kind: one.kind, to: one.to, nth: one.nth, of: one.of, share: shareOf(one), waiting: one.waiting, away: one.away, ended: one.ended } : null;
};
const shareOf = (one: Going) => (one.nth - 1 + one.share) / one.of;
export async function closeShipments() {
  for (const one of all.values()) if (!one.ended && !one.final) one.stop.abort();
  await queue;
}

export function stopShip(id: string) {
  const one = all.get(id);
  if (!one || one.ended) throw new Error("복사 중이 아님");
  if (one.final) throw new Error("거의 끝나서 취소할 수 없음");
  one.stop.abort();
}

class Away extends Error {} // no line to that PC now
class Stopped extends Error { constructor() { super("취소됨"); } }

// What is asked of a PC, here or there. `level`: whose; the pieces themselves are only for this program, see needs() in login.ts.
type Into = { same?: boolean; replaced?: boolean; locked?: boolean; pass: string; cloud: boolean; title: string };
type Side = { pc: string; ask: <T>(what: string, body: object, level?: Level) => Promise<T> };
const here: Record<string, (b: never) => Promise<unknown>> = {
  offer: (b: { job: string; from: string; name: string; gone: boolean; lock?: boolean }) => offer(b, b.gone),
  names: async (b: { pass: string; from: number }) => namesOf(b.pass, b.from),
  read: (b: { pass: string; at: number }) => readPiece(b.pass, b.at),
  close: (b: { pass: string }) => closeOut(b.pass),
  leave: (b: { pass: string; job: string; from: string; name: string }) => leave(b),
  there: (b: { depot: string; job: string; name: string }) => there(b),
  accept: (b: Accept & { overwrite?: boolean; same?: boolean; over?: string }) => accept(b, { quiet: true, overwrite: b.overwrite, same: b.same, over: b.over }),
  list: (b: { pass: string; at: number; files: Name[] }) => takeNames(b.pass, b.at, b.files),
  write: (b: { pass: string; at: number; data: Buffer }) => writePiece(b.pass, b.at, b.data),
  finish: (b: { pass: string; sum: string }) => finish(b.pass, b.sum),
  step: (b: { pass: string }) => stepOf(b.pass),
  abort: (b: { pass: string }) => abort(b.pass),
};
function side(pc: string, title: string, memberLevel: Level): Side {
  if (!pc) return { pc, ask: (what, body) => here[what](body as never) as Promise<never> };
  return { pc, ask: async <T>(what: string, body: object, level: Level = memberLevel) => {
    const { data } = body as { data?: Buffer };
    const { status, body: said } = await through(pc, level, "POST", `/api/ship/${what === "there" ? "standing" : what}`, data ? { ...body, data: data.toString("base64") } : body, true).catch((e: Error) => { throw new Away(`${title}: ${e.message}`); });
    const { error, data: got } = (said ?? {}) as { error?: string; data?: string };
    if (status >= 500) throw new Away(`${title}: ${error}`);
    if (status === 404 || (status === 403 && error === "다른 PC에서는 사용 불가")) throw new Error(`${title}: 프로그램 버전업 필요`);
    if (status >= 400) throw new Error(error ?? "처리 실패");
    return (got === undefined ? said : { data: Buffer.from(got, "base64") }) as T;
  } };
}

// What is to be locked never goes into a cloud without: a PC with an older version would not do it.
async function settled(target: Side, first: Offer, into: Into, title: string): Promise<Into> {
  if (!first.lock || !into.cloud || into.locked) return into;
  await target.ask("abort", { pass: into.pass }).catch(() => {});
  throw new Error(`${title}: 프로그램 버전업 필요`);
}
// Whose PC it is stands there only when it goes to another one.
const between = (cross: boolean, pc: string | undefined, title: string | undefined) => [cross && pc, title].filter(Boolean).join(" ");
const cardOf = (jobs: Job[], pc: string, id: string) => (pc ? stateOf(pc)?.jobs : jobs)?.find((j) => j.id === id);
const stateNow = (one: Going) => ({ count: one.of, share: shareOf(one), ended: one.ended });

const AGAIN = 2000, POLL = 500; // ms
export async function ship(wish: Wish, level: Level, move: boolean) {
  if (starting.has(wish.id)) throw new Error("백업 파일을 복사하거나 옮기는 중. 끝난 뒤 가능");
  starting.add(wish.id);
  try { await start(wish, level, move); } finally { starting.delete(wish.id); }
}

// What lies there already under that name, beside the one that would be sent: nothing is brought for it. The same file reached another way is never a copy.
export async function shipThere({ id, from, name, pc, to, depot }: Wish, level: Level): Promise<Standing> {
  const list = (await read()).pcs?.list ?? [], named = (one: string) => (one ? list.find((p) => p.id === one)?.name : os.hostname());
  if (named(pc) === undefined || named(to) === undefined) throw new Error("없는 PC");
  const its = await side(to, named(to)!, level).ask<There>("there", { depot, job: id, name });
  if (!its.there) return { there: null };
  const source = side(pc, named(pc)!, level), { pass, bytes, made, mark } = await source.ask<Offer>("offer", { job: id, from, name, gone: false }, level);
  await source.ask("close", { pass }).catch(() => {});
  return { sent: { bytes, at: made }, there: its.there, ...(mark && mark === its.itself && { same: true as const }) };
}

// Keep one queue slot and cancellation handle across the whole cloud batch.
export async function shipBatch(wish: Wish, items: unknown[], level: Level, move: boolean, overwrite: boolean) {
  const { id, pc, to, depot } = wish;
  const files = new Map<string, string>();
  for (const item of items) {
    const { name, from } = (item ?? {}) as Partial<Wish>;
    if (!name || !from || typeof name !== "string" || typeof from !== "string" || !/^[\w-]+$/.test(from)) throw new Error("없는 백업 파일");
    files.set(name, from);
  }
  if (!files.size) throw new Error("없는 백업 파일");
  const { pcs, jobs } = await read(), list = pcs?.list ?? [];
  const named = (key: string) => key ? list.find((p) => p.id === key)?.name : os.hostname();
  if (!named(pc) || !named(to)) throw new Error("없는 PC");
  if (shared.updating || shared.reserved) throw new Error("버전업 중. 끝난 뒤 가능");
  if (starting.has(id) || (all.has(id) && !all.get(id)!.ended)) throw new Error("백업 파일을 복사하거나 옮기는 중. 끝난 뒤 가능");
  const source = side(pc, named(pc)!, level), target = side(to, named(to)!, level), by = actor();
  const one: Going = { job: id, kind: move ? "move" : "copy", to: "", nth: 1, of: files.size, share: 0, waiting: true, stop: new AbortController(), final: false };
  all.set(id, one);
  let title = "";
  const froms = new Set(files.values());
  follow({ pc, act: one.kind, name: files.size === 1 ? [...files.keys()][0] : undefined, from: between(pc !== to, named(pc), froms.size === 1 ? placeTitle(cardOf(jobs, pc, id), [...froms][0]) : undefined) },
    () => ({ ...stateNow(one), to: between(pc !== to, named(to), title) }));
  const began = Date.now();
  queue = queue.then(() => as(by, async () => {
    const result = new TransferResult();
    let nth = 0, size = 0, stopped = false;
    let job = jobs.find((j) => j.id === id) as { id: string; name: string } | undefined;
    for (const [name, from] of files) {
      if (one.stop.signal.aborted) { stopped = true; break; }
      Object.assign(one, { nth: ++nth, share: 0, final: false, waiting: false, away: undefined });
      try {
        const first = await source.ask<Offer>("offer", { job: id, from, name, gone: move, lock: true }, level);
        job = first.job;
        visible.set(id, { id, name: job.name, type: first.job.type, pc });
        let into: Into;
        try {
          if (one.stop.signal.aborted) throw new Stopped();
          into = await settled(target, first, await target.ask<Into>("accept", { ...first, pass: undefined, depot, overwrite, same: move }, level), named(to)!);
        } catch (e) {
          await source.ask("close", { pass: first.pass }).catch(() => {});
          if ((e as Error).message === "이미 그 저장소에 있음" && !overwrite) { result.present++; continue; }
          throw e;
        }
        title = into.title;
        one.to = [list.length ? named(to) : "", into.title].filter(Boolean).join(" ");
        shared.changed?.();
        await carry(one, source, target, { ...wish, name, from }, first, into, move, level);
        if (into.replaced) result.replaced++;
        else if (into.same) result[move ? "dropped" : "present"]++;
        else result.done++;
        size += first.bytes;
      } catch (e) {
        if (e instanceof Stopped || one.stop.signal.aborted) { stopped = true; break; }
        result.fail(mask((e as Error).message));
      }
    }
    const good = !stopped && !result.failed, text = stopped ? "취소됨" : result.text(move);
    if (good) one.share = 1;
    Object.assign(one, { waiting: false, away: undefined, ended: { good, text, at: new Date().toISOString() } });
    shared.changed?.();
    setTimeout(() => { if (all.get(id) === one && visible.delete(id)) shared.changed?.(); }, 5000).unref();
    await update((d) => addAct(d, job ?? { id, name: id }, `백업 파일 ${move ? "이동" : "복사"} ${text}`, good ? "ok" : stopped ? "off" : "failed", by, { kind: one.kind, facts: [["내용", text]], size, ms: Date.now() - began })).catch(console.error);
  }));
}

async function start(wish: Wish, level: Level, move: boolean) {
  const { id, from, name, pc, to, depot, over } = wish, { jobs, pcs, guests = [] } = await read(), list = pcs?.list ?? [];
  const named = (one: string) => (one ? list.find((p) => p.id === one)?.name : os.hostname());
  if (named(pc) === undefined || named(to) === undefined) throw new Error("없는 PC");
  if (shared.updating || shared.reserved) throw new Error("버전업 중. 끝난 뒤 가능");
  if (all.has(id) && !all.get(id)!.ended) throw new Error("백업 파일을 복사하거나 옮기는 중. 끝난 뒤 가능");
  const source = side(pc, named(pc)!, level), target = side(to, named(to)!, level), by = actor();
  // Said at once when it cannot be: the rights are looked at on each PC, as if it was asked there.
  const first = await source.ask<Offer>("offer", { job: id, from, name, gone: move, lock: true }, level);
  const what = { ...first, pass: undefined };
  let into: Into;
  try {
    into = await settled(target, first, await target.ask<Into>("accept", { ...what, depot, same: move, ...(over && { over }) }, level), named(to)!);
  } catch (e) {
    await source.ask("close", { pass: first.pass }).catch(() => {});
    throw e;
  }
  const title = [list.length ? named(to) : "", into.title].filter(Boolean).join("\u2002");
  const one: Going = { job: id, file: name, from, kind: move ? "move" : "copy", to: title, nth: 1, of: 1, share: 0, waiting: true, stop: new AbortController(), final: false };
  all.set(id, one);
  const item = { id, name: what.job.name, type: what.job.type, pc };
  visible.set(id, item);
  follow({ pc, act: one.kind, name, from: between(pc !== to, named(pc), placeTitle(cardOf(jobs, pc, id), from)), to: between(pc !== to, named(to), into.title) }, () => stateNow(one));
  const job = jobs.find((j) => j.id === id) ?? { id, name: guests.find((g) => g.job.id === id)?.job.name ?? what.job.name };
  queue = queue.then(() => as(by, async () => {
    const began = Date.now();
    let good = false, text = "", stopped = false;
    try {
      await carry(one, source, target, wish, first, into, move, level);
      good = true;
      text = into.same ? move ? TransferResult.DROPPED : "이미 있음" : move ? "백업 파일 이동 완료" : "백업 파일 복사 완료";
    } catch (e) {
      stopped = e instanceof Stopped;
      text = mask((e as Error).message);
      if (!stopped) console.error("backup file not sent", id, name, text);
    }
    if (good) one.share = 1;
    Object.assign(one, { waiting: false, away: undefined, ended: { good, text, at: new Date().toISOString() } });
    // Keep even a very fast result long enough for a batched live update.
    setTimeout(() => { if (visible.get(id) === item && visible.delete(id)) shared.changed?.(); }, 5000).unref();
    log(`${id}: ${name} to ${title}: ${text}`);
    const word = move ? "이동" : "복사";
    // Not in the words that a copy store of the backup itself is known by, see isCopied in places.ts.
    await update((d) => addAct(d, job, `다른 저장소로 ${word} ${good ? "완료" : stopped ? "취소" : "실패"} ${title}${good || stopped ? "" : ` ${text}`}`, good ? "ok" : stopped ? "off" : "failed", by, { kind: "copy", facts: [["파일", name], ["원래 PC", named(pc)!], [move ? "옮긴 곳" : "복사한 곳", title], [good || stopped ? "내용" : "이유", text]], size: what.bytes, ms: Date.now() - began })).catch(console.error);
    shared.changed?.();
  }));
}

async function carry(one: Going, source: Side, target: Side, { id, from, name }: Wish, first: Offer, into: Into, move: boolean, level: Level) {
  const { signal } = one.stop, half = into.cloud ? 0.5 : 0.92; // how much of the whole the bringing is
  let { pass } = first, moved = Date.now(), sum = "", lost = false; // lost: an answer never came
  const check = () => { if (signal.aborted) throw new Stopped(); };
  const rest = (ms: number) => new Promise<void>((done) => { const end = () => { clearTimeout(timer); signal.removeEventListener("abort", end); done(); }, timer = setTimeout(end, ms); signal.addEventListener("abort", end); });
  const set = (now: Partial<Copying>) => { const before = JSON.stringify([one.waiting, one.away, Math.floor(one.share * 200)]); Object.assign(one, now); if (JSON.stringify([one.waiting, one.away, Math.floor(one.share * 200)]) !== before) shared.changed?.(); };
  // A prefetched read may finish while a write is still waiting for the other PC.
  const paused = new Map<Side, boolean>();
  const waiting = (side: Side, away?: boolean) => {
    if (away === undefined) paused.delete(side); else paused.set(side, away);
    set({ waiting: paused.size > 0, away: [...paused.values()].some(Boolean) || undefined });
  };
  // Asks until there is an answer: a PC that is away is waited for, and one that makes a backup is not disturbed.
  async function ask<T extends object>(to: Side, what: string, body: object, level?: Level): Promise<T> {
    for (let slow = AGAIN; ;) {
      if (!one.final) check();
      try {
        const said = await to.ask<T | { wait: true }>(what, body, level);
        moved = Date.now();
        if (!(said && "wait" in said)) { waiting(to); return said as T; }
        waiting(to, false);
      } catch (e) {
        if (!(e instanceof Away)) throw e;
        lost = true;
        if (Date.now() - moved > FIXED.ship) throw new Error(`${e.message}. 다시 연결되지 않아 중단`);
        waiting(to, true);
        slow = Math.min(slow * 1.5, 15000);
      }
      if (!one.final) check();
      await rest(slow);
    }
  }
  try {
    const transfer = async (verify: boolean) => {
      const hash = createHash("sha256");
      // What the source has can only be the same after it was started again.
      const again = async () => {
        let next: Offer | undefined;
        while (!next) next = await ask<Offer>(source, "offer", { job: id, from, name, gone: move }, level).catch(async (e: Error) => { if (!e.message.startsWith("백업 중")) throw e; set({ waiting: true, away: undefined }); await rest(AGAIN); return undefined; });
        if (next.bytes !== first.bytes || next.count !== first.count || next.folder !== first.folder || next.made !== first.made) throw new Error("보내는 동안 백업 파일이 바뀜");
        pass = next.pass;
      };
      const asks = async <T extends object>(what: string, body: object): Promise<T> => { try { return await ask<T>(source, what, { ...body, pass }); } catch (e) { if ((e as Error).message !== LOST) throw e; await again(); return ask<T>(source, what, { ...body, pass }); } };
      if (verify) {
        await source.ask("close", { pass }).catch(() => {});
        await again();
      }
      for (let at = 0; at < first.count; at += PAGE) {
        const names = await asks<{ files: Name[] }>("names", { from: at, take: PAGE });
        const files = names.files.slice(0, PAGE); // older senders return 256
        for (const entry of files) hash.update(JSON.stringify(entry));
        if (!verify) await ask(target, "list", { pass: into.pass, at, files });
      }
      if (!verify && !first.count) await ask(target, "list", { pass: into.pass, at: 0, files: [] });
      const piece = (at: number) => { const next = asks<{ data: Buffer }>("read", { at }); next.catch(() => {}); return next; };
      // One piece is on its way while the next is read: never more than two are held here.
      for (let at = 0, next = first.bytes ? piece(0) : undefined; next; ) {
        const { data } = await next;
        if (!data.length) throw new Error("백업 파일을 끝까지 읽지 못함");
        hash.update(data);
        const now = at;
        at += data.length;
        next = at < first.bytes ? piece(at) : undefined;
        if (!verify && !into.same) await ask(target, "write", { pass: into.pass, at: now, data }); // what is there already is only compared
        set({ share: verify ? Math.max(one.share, 0.9 + 0.1 * at / first.bytes) : (at / first.bytes) * half * (move ? 0.9 : 1) });
      }
      return hash.digest("hex");
    };
    sum = await transfer(false);
    await settle();
    if ((move || lost) && await transfer(true) !== sum) throw new Error("보내는 동안 백업 파일이 바뀜");
    check();
    if (move) {
      one.final = true;
      await ask(source, "leave", { job: id, from, name, pass }, level).catch((e: Error) => { throw new Error(`복사 완료. 원본은 삭제 안 함: ${e.message}`); });
    }
  } catch (e) {
    // Nothing that is not whole stays there. When that PC is away it does so by itself later, see clearParcels.
    const late = await target.ask("abort", { pass: into.pass }).then(() => false, (no: Error) => no.message.startsWith("거의 끝나서"));
    if (move || !(e instanceof Stopped) || !late) throw e;
    one.final = true; // it was whole already when that was pressed
    await settle();
  } finally {
    await source.ask("close", { pass }).catch(() => {});
  }
  async function settle() {
    for (;;) {
      await ask(target, "finish", { pass: into.pass, sum });
      const { step, share, why } = await ask<{ step: string; share: number; why?: string }>(target, "step", { pass: into.pass });
      if (step === "failed") throw new Error(why);
      if (step === "done") return;
      const back = into.cloud ? 0.05 : 0;
      set({ share: Math.max(one.share, (move ? 0.9 : 1) * (step === "checks" ? half + share * (into.cloud ? back : 1 - half) : half + back + share * (1 - half - back))) });
      await rest(POLL);
    }
  }
}
