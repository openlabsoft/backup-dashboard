import { TransferResult } from "@/lib/transfer-result";
import type { Standing } from "@/lib/disk-moves";
import type { Copying } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import type { Way } from "./Carry";
import { cardFor, type Egg } from "./files-of";
import { at } from "./me";
import { drawMany, endOf, followShip, hush } from "./transfers";

// Several backup files to one permanent store, one after another in the very way a single one goes, see Carry.tsx: what goes wrong with one leaves its original where it is, and the others go on.
export type Goal = { pc: string; depot: string; store?: string; sub?: string; out?: string; back?: { place: string; was: string }; cloud: boolean; title: string }; // store: a folder that is only for its card; sub: into another folder there than that of the card, where it stays on its PC; out: into this folder outside of the stores instead; back: to where its backup saved it, which only undoing does, see explorer/undo.ts
export type Load = { egg: Egg; to: Goal; over?: string }; // over: which file there gives way to it

const isOurs = (egg: Egg) => egg.job.id.startsWith(OURS);
// A file in a store that the card itself sends to lies there as one of its own: only that PC itself puts another one in its place.
const mine = ({ egg: { job, spots, also = [] }, to }: Load) => [...spots, ...also].some((s) => !s.file.guest && s.pc === job.pc && (to.store ? s.id.startsWith(`store ${to.store} `) : s.pc === to.pc && s.file.depot === to.depot));
export const ships = (load: Load) => { const { egg: { spots: [spot] }, to } = load; return to.out !== undefined ? false : to.cloud || spot.pc !== to.pc || (!!spot.file.guest && !mine(load)); };
const goesFar = (load: Load) => isOurs(load.egg) || ships(load); // through ship.ts, or on its PC alone
const wish = (load: Load) => {
  const { egg: { job, spots: [spot] }, to } = load, its = { id: job.id, from: spot.id, name: spot.file.name };
  if (to.out !== undefined) return { ...its, out: to.out };
  if (to.back) return { ...its, back: to.back.place, was: to.back.was };
  return goesFar(load) ? { ...its, pc: spot.pc, to: to.pc, depot: to.depot } : { ...its, ...(to.store ? { store: to.store } : { depot: to.depot, ...(to.sub && { sub: to.sub }) }) };
};
// What lies there by that name already.
export const lookThere = (load: Load) => ask<Standing>(load.to.out !== undefined ? at(load.to.pc, "/api/explore/out/there") : goesFar(load) ? "/api/ship/there" : at(load.egg.job.pc, "/api/disks/there"), "POST", wish(load));

type Ended = NonNullable<Copying["ended"]>;
let runs = 0;
export async function sendMany(loads: Load[], way: Way, done: () => void) {
  const key = `many ${++runs}`, result = new TransferResult(), { title } = loads[0].to, of = loads.length, cards = new Set(loads.map(({ egg }) => egg.job.id));
  let nth = 1, share = 0, stopped = false, halt: (() => Promise<unknown>) | undefined, quits: (() => void) | undefined;
  const draw = (ended?: Ended) => drawMany(key, { kind: way, to: title, nth, of, share: ended?.good ? 1 : (nth - 1 + share) / of, waiting: false, ...(ended && { ended }) }, stop);
  // One that is only just asked for is not known yet. What nobody knows of after that, as after a restart, ends here.
  async function stop() {
    stopped = true;
    for (let last = false; ; last = true) {
      const now = halt, quit = quits;
      const lost = await now?.().then(() => false, (e: Error) => e.message === "복사 중이 아님");
      if (!lost) return;
      if (last) return quit?.();
      await new Promise((ok) => setTimeout(ok, 700));
    }
  }
  const speak = hush(cards);
  draw();
  for (const [i, load] of loads.entries()) {
    if (stopped) break;
    nth = i + 1;
    share = 0;
    draw();
    try {
      const ended = await (load.to.out === undefined ? one : aside)(load, (now) => { share = now; draw(); });
      if (ended.good) { if (load.over) result.replaced++; else if (ended.text === TransferResult.DROPPED) result.dropped++; else if (ended.text === "이미 있음") result.present++; else result.done++; }
      else if (ended.text !== "취소됨") result.fail(ended.text);
      else stopped = true;
    } catch (e) { result.fail(e); }
    done();
  }
  speak();
  const went = result.done + result.dropped + result.replaced + result.present + result.failed > 0;
  draw({ good: !stopped && !result.failed, text: stopped ? "취소됨" : result.text(way === "move"), at: new Date().toISOString() });
  return went;

  // Out of the stores. The PC that it lies on tells how it goes.
  async function aside(load: Load, tell: (share: number) => void): Promise<Ended> {
    const { egg: { job: { id } }, to: { pc } } = load, say = <T>(what: string, body: object) => ask<T>(at(pc, `/api/explore/out${what}`), "POST", body);
    let left = false;
    quits = () => { left = true; };
    halt = () => say("/stop", { id });
    await say("", { ...wish(load), move: way === "move", ...(load.over && { over: load.over }) });
    for (let wait = 60; ; wait = Math.min(400, wait * 2)) {
      await new Promise((ok) => setTimeout(ok, wait));
      if (left) return { good: false, text: "취소됨", at: "" };
      const { copying } = await say<{ copying: Copying | null }>("/state", { id });
      if (!copying) return { good: false, text: "대시보드가 다시 켜져 중단", at: "" };
      if (copying.ended) return copying.ended;
      tell(copying.share);
    }
  }
  function one(load: Load, tell: (share: number) => void): Promise<Ended> {
    const { egg } = load, { job, spots: [spot] } = egg, body = { ...wish(load), ...(load.over && { over: load.over }) }, ours = isOurs(egg), far = goesFar(load);
    return new Promise((ok, no) => {
      let quit: () => void = () => {};
      const over = (ended: Ended) => { quit(); ok(ended); }, wrong = (e: Error) => { quit(); no(e); };
      quits = () => over({ good: false, text: "취소됨", at: "" });
      halt = () => ask(far ? "/api/ship/stop" : `/api/jobs/${job.id}/copies/stop`, "POST", far ? { id: job.id } : undefined);
      const url = far ? `/api/ship/${way}` : way === "move" ? at(job.pc, "/api/disks/move") : `/api/jobs/${job.id}/copies/one`;
      if (ours || !far) quit = endOf(ours ? "virtual" : "card", job.pc ?? "", job.id, cardFor(job.id)?.copying?.ended?.at, tell, over);
      ask(url, "POST", body).then(() => {
        if (!ours && far) quit = followShip(job.id, spot.pc, 500, (now) => { if (!now) over({ good: false, text: "대시보드가 다시 켜져 중단", at: "" }); else if (now.ended) over(now.ended); else tell(now.share); });
      }, wrong);
    });
  }
}
