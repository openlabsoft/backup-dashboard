import { randomUUID } from "node:crypto";
import os from "node:os";
import { PassThrough, type Readable } from "node:stream";
import { always, check, count, newRun, type Run, sleep, within } from "./cancel";
import { dockSettings, viewOf } from "./dock-settings";
import { Box, cardMark, dropBox, lookFor, type Spec, Undone } from "./drill-box";
import { forgetBox, liveBox, lookDocking, setDocking, turnBox } from "./drill-live";
import { type BoxKept, type BoxLive, type BoxSeen, type DockFacts, type DockLook, type DockSettings, boxFor, isBoxed, PLAIN } from "./drill-kinds";
import { mask } from "./log";
import { PIECE } from "./parcels";
import { system } from "./platform";
import { through } from "./pcs";
import { read } from "./store";
import type { System } from "./types";

// The Docker that a restore drill uses: that of this PC, or that of a PC that is looked after from here. There the same container is run by the dashboard of that PC,
// which gets the unpacked backup in pieces over the line that is there anyway. Docker itself is opened to nobody.
export type Dock = { readonly spec: Spec; install: () => Promise<void>; put: (tar: Readable, size: number) => Promise<void>; boot: () => Promise<void>; look: () => Promise<DockFacts>; close: (keep?: boolean) => Promise<void>; see: () => Promise<BoxSeen | undefined>; readonly kept?: BoxKept };

// ---- On the PC with Docker, for another one ----

const MOST = 2; // at once
const QUIET = 5 * 60 * 1000; // without a word from the other PC all is taken away again
const WAITS = 4; // pieces that may lie here until Docker takes them
type Work = { pass: string; box: Box; run: Run; input: PassThrough; got: number; what?: string; done?: { facts?: DockFacts } | { error: string; undone?: boolean }; task: Promise<void>; timer?: NodeJS.Timeout };
const works = new Map<string, Work>();
const LOST = "도커가 있는 PC에서 테스트가 끊김";

const workOf = (pass: string) => {
  const one = works.get(pass);
  if (!one) throw new Error(LOST);
  clearTimeout(one.timer);
  one.timer = setTimeout(() => void closeWork(pass).catch(console.error), QUIET);
  one.timer.unref();
  return one;
};
export function openWork(spec: Spec): { pass: string } {
  if (!spec || !isBoxed(spec.type) || typeof spec.version !== "string" || !(spec.size >= 0) || !(spec.hours > 0)) throw new Error("잘못된 요청");
  if (works.size >= MOST) throw new Error("그 PC의 도커에서 다른 복원 테스트 중");
  const pass = randomUUID(), { type, version, size, keep, card } = spec;
  if (card !== undefined && (typeof card !== "string" || card.length > 200)) throw new Error("잘못된 요청");
  works.set(pass, { pass, box: new Box({ type, version, size: Number(size), hours: Math.min(Number(spec.hours), 8760), ...(keep === true && { keep }), ...(card && { card }), options: {} }), run: newRun(), input: new PassThrough({ highWaterMark: PIECE * WAITS }), got: 0, task: Promise.resolve() });
  workOf(pass);
  return { pass };
}
const TASKS = ["install", "put", "boot", "look"] as const;
export function doWork(pass: string, what: string, options?: Record<string, unknown>) {
  const one = workOf(pass), task = TASKS.find((name) => name === what);
  if (!task) throw new Error("잘못된 요청");
  if (one.what === task) return { ok: true }; // asked again, as the answer did not get there
  if (one.what && !one.done) throw new Error("진행 중");
  for (const [name, value] of Object.entries(options ?? {})) {
    if (!/^[a-z]+$/.test(name) || typeof value !== "string" || value.length > 4000) throw new Error("잘못된 요청");
    one.box.spec.options[name] = value;
  }
  Object.assign(one, { what: task, done: undefined });
  Object.assign(one.run.progress, { share: 0, done: undefined, total: undefined });
  one.task = within(one.run, async () => (task === "put" ? one.box.put(one.input) : task === "look" ? one.box.look() : one.box[task]()))
    .then((facts) => { one.done = { ...(facts && { facts }) }; }, (e: Error) => { one.done = { error: mask(e.message), ...(e instanceof Undone && { undone: true }) }; });
  return { ok: true };
}
export function writeWork(pass: string, at: number, data: Buffer) {
  const one = workOf(pass);
  if (one.what === "put" && one.done && "error" in one.done) return { has: at + data.length }; // the step says why
  if (at + data.length <= one.got) return { has: one.got };
  if (at !== one.got) throw new Error(LOST);
  if (one.input.writableNeedDrain) return { wait: true };
  one.got += data.length;
  one.input.write(data);
  return { has: one.got };
}
export function endWork(pass: string) { workOf(pass).input.end(); return { ok: true }; }
export function stepWork(pass: string) {
  const { done, run: { progress } } = workOf(pass);
  return { share: progress.share ?? 0, done: progress.done, total: progress.total, ...(done && { ended: done }) };
}
export const seeWork = async (pass: string) => ({ seen: (await works.get(pass)?.box.see()) ?? null });
// keep: the container stays there. Only when that was wanted from the beginning.
export async function closeWork(pass: string, keep = false): Promise<{ ok: true; kept?: BoxKept }> {
  const one = works.get(pass);
  if (!one) return { ok: true };
  clearTimeout(one.timer);
  works.delete(pass);
  one.run.abort.abort();
  one.input.destroy();
  await one.task;
  await one.box.close(keep);
  return { ok: true, ...(one.box.kept?.stays && { kept: one.box.kept }) };
}
export async function closeWorks() { await Promise.allSettled([...works.keys()].map((pass) => closeWork(pass))); }

// ---- On the PC of the backup ----

export type DockPc = { id: string; name: string; system?: System }; // system: none from an older version
export async function dockPcs(): Promise<DockPc[]> {
  return [{ id: "", name: os.hostname(), system }, ...((await read()).pcs?.list ?? []).map(({ id, name, system }) => ({ id, name, system }))];
}
const named = async (pc: string) => (await dockPcs()).find(({ id }) => id === pc)?.name;

class Away extends Error {}
async function order<T>(pc: string, what: string, body: object): Promise<T> {
  const { status, body: said } = await through(pc, "edit", "POST", `/api/drills/box/${what}`, body, true).catch((e: Error) => { throw new Away(e.message); });
  const { error } = (said ?? {}) as { error?: string };
  if (status === 404 || status === 403) throw new Undone("도커가 있는 PC의 프로그램 버전업 필요");
  if (status >= 400) throw new Undone(error ?? "처리 실패");
  return said as T;
}

export async function lookDock(pc: string, type: string, version?: string, more = false): Promise<DockLook & { name?: string }> {
  if (!isBoxed(type)) throw new Error("도커 복원이 없는 종류");
  const name = await named(pc);
  if (name === undefined) return { state: "bad", why: "없는 PC" };
  try {
    return { ...(await (pc ? order<DockLook>(pc, "look", { type, version, more }) : lookFor(type, version, more))), name };
  } catch (e) {
    if (pc && type === PLAIN && (e as Error).message === "도커 복원이 없는 종류") return { state: "bad", why: "도커가 있는 PC의 프로그램 버전업 필요", name }; // it knows only programs
    return { state: "bad", why: e instanceof Away ? "PC와 연결이 끊김" : (e as Error).message, name };
  }
}

const AGAIN = 2000, PATIENT = 3 * 60 * 1000; // ms: how soon it is asked again, and for how long a line may be gone
class Far implements Dock {
  private pass = "";
  private alive?: NodeJS.Timeout;
  private readonly pc: string;
  readonly spec: Spec;
  constructor(pc: string, spec: Spec) { this.pc = pc; this.spec = spec; }

  private async ask<T>(what: string, body: object = {}): Promise<T> {
    for (const until = Date.now() + PATIENT; ;) {
      check();
      try { return await order<T>(this.pc, what, { pass: this.pass, ...body }); } catch (e) {
        if (!(e instanceof Away)) throw e;
        if (Date.now() > until) throw new Undone("도커가 있는 PC와 연결이 끊김");
      }
      await sleep(AGAIN);
    }
  }
  private async done(): Promise<DockFacts> {
    for (let pause = 300; ; pause = Math.min(1000, pause + 100)) {
      const { share, done, total, ended } = await this.ask<ReturnType<typeof stepWork>>("step");
      if (done !== undefined) count(done, total, "bytes", { share }); else count(0, undefined, "bytes", { share });
      if (ended && "error" in ended) throw ended.undone ? new Undone(ended.error) : new Error(ended.error);
      if (ended) return ended.facts ?? {};
      await sleep(pause);
    }
  }
  private async task(what: string) { await this.ask("do", { what, options: this.spec.options }); return this.done(); }

  async install() {
    this.pass = (await order<{ pass: string }>(this.pc, "open", { spec: { ...this.spec, options: {} } }).catch((e: Error) => { throw e instanceof Away ? new Undone("도커가 있는 PC와 연결이 끊김") : e; })).pass;
    // Unpacking here can take long: the other PC has to know that somebody still wants it.
    this.alive = setInterval(() => void order(this.pc, "step", { pass: this.pass }).catch(() => {}), 60_000);
    this.alive.unref();
    await this.task("install");
    const seen = await this.see();
    if (seen) this.kept = { name: seen.name, id: seen.id, image: seen.image };
  }
  kept?: BoxKept;
  // An older version there does not tell.
  async see() { return this.pass ? order<{ seen: BoxSeen | null }>(this.pc, "see", { pass: this.pass }).then(({ seen }) => seen ?? undefined, () => undefined) : undefined; }
  async put(tar: Readable, size: number) {
    await this.ask("do", { what: "put", options: this.spec.options });
    let at = 0, parts: Buffer[] = [], held = 0;
    const send = async () => {
      if (!held) return;
      const data = Buffer.concat(parts).toString("base64"), length = held;
      parts = []; held = 0;
      while ("wait" in await this.ask<{ has: number } | { wait: true }>("write", { at, data })) await sleep(200);
      at += length;
      count(Math.min(at, size), size, "bytes", { share: Math.min(1, at / (size || 1)) * 0.95 });
    };
    for await (const part of tar as AsyncIterable<Buffer>) {
      for (let from = 0; from < part.length;) {
        const some = part.subarray(from, from + PIECE - held);
        parts.push(some); held += some.length; from += some.length;
        if (held === PIECE) await send();
      }
    }
    await send();
    await this.ask("end");
    await this.done();
  }
  async boot() { await this.task("boot"); }
  look() { return this.task("look"); }
  async close(keep = false) {
    clearInterval(this.alive);
    if (!this.pass) return;
    // When that PC is away it takes all away by itself a little later.
    const { kept } = await always(() => order<{ kept?: BoxKept }>(this.pc, "close", { pass: this.pass, ...(keep && { keep }) }));
    if (kept) this.kept = kept;
  }
}
class Near implements Dock {
  private readonly box: Box;
  readonly spec: Spec;
  constructor(spec: Spec) { this.spec = spec; this.box = new Box(spec); }
  install() { return this.box.install(); }
  async put(tar: Readable, size: number) {
    let done = 0;
    tar.on("data", (part: Buffer) => { done += part.length; count(Math.min(done, size), size, "bytes", { share: Math.min(1, done / (size || 1)) * 0.95 }); });
    await this.box.put(tar);
  }
  boot() { return this.box.boot(); }
  look() { return this.box.look(); }
  close(keep = false) { return this.box.close(keep); }
  see() { return this.box.see(); }
  get kept() { return this.box.kept; }
}
// By the card, as long as its test runs.
const inUse = new Map<string, Dock>();
export function dockAt(pc: string, spec: Spec, job: string): Dock {
  const dock = pc ? new Far(pc, spec) : new Near(spec), close = dock.close.bind(dock);
  inUse.set(job, dock);
  dock.close = (keep) => close(keep).finally(() => { if (inUse.get(job) === dock) inUse.delete(job); });
  return dock;
}
export const seeBox = async (job: string) => ({ seen: (await inUse.get(job)?.see()) ?? null });
// What was left in a container goes. pc: whose Docker it is in.
export async function dropKept(pc: string, name: string) {
  if (!pc) { await forgetBox(name); return dropBox(name); }
  await order(pc, "drop", { name }).catch((e: Error) => { throw e instanceof Away ? new Undone("PC와 연결이 끊김") : e; });
}
// Whether one that was left is on, and switching it on and off.
export async function liveKept(pc: string, name: string): Promise<BoxLive> {
  try { return pc ? await order<BoxLive>(pc, "live", { name }) : await liveBox(name); } catch (e) { return { state: "off", why: e instanceof Away ? "PC와 연결이 끊김" : (e as Error).message }; }
}
export async function turnKept(pc: string, name: string, on: boolean) {
  if (!pc) return void turnBox(name, on);
  await order(pc, "turn", { name, on }).catch((e: Error) => { throw e instanceof Away ? new Undone("PC와 연결이 끊김") : e; });
}
// How the containers of that Docker are switched on. card: whose port it is about. set: what is to be another way from now on. plain: only what was chosen, without a look at what this Docker has. An older version there knows none of it.
export async function docking(pc: string, card: string, set?: Record<string, unknown>, plain = false): Promise<DockSettings> {
  if (!pc && plain) return viewOf(await dockSettings(), cardMark(card));
  const job = (await read()).jobs.find(({ id }) => id === card), type = job && boxFor(job.type);
  if (!pc) return set ? setDocking(card, set, type) : lookDocking(card, type);
  return order<DockSettings>(pc, "setup", { card, type, ...(set && { set }) }).catch((e: Error) => { if (plain && !(e instanceof Away)) return viewOf({}, ""); throw e instanceof Away ? new Undone("PC와 연결이 끊김") : e; });
}
export const dockName = async (pc: string) => (await named(pc)) ?? "";
