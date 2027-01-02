import { createHash } from "node:crypto";
import type { TaskSums } from "../disks";
import { allPrefix, dayPrefix, type Rule } from "../keep";
import type { PreviewSums } from "../retention-sums";
import type { JobView, LogEntry } from "../types";
import { OURS } from "../virtual-id";
import { ENDS, endOf } from "./cards";
import { inTurn } from "./crowd";
import { copiesOf, removeKept } from "./stores";
import { cardsOn, change, copiedOf, diskOf, faultOf, isBusy, isLost, logOf, stir, w } from "./world";
import { fileOf } from "../steps";

// Old backup files of all cards of a PC deleted at once, without a list of them: there can be a hundred thousand on each. Of every card only is reckoned how many of its newest ones stay.
export type Where = "main" | "copies";
type Clean = { kept: number; files: number; size: number; lost: number; spared: number; stores: number };
type Plan = Clean & { mark: string; cards: { id: string; stay: number; of: number }[] }; // of: how many there are
type Ticket = { pc: string; where: Where; rule: Rule; mark: string };
type Mine = { sums: TaskSums; at?: string }; // at: when it was over
const TICKETS = 5000, WHOLE = 4000, TURN = 80, TELL = 1000; // ms for all of them, between two times that some go, and until the pages are told again

const staysOf = (rule: Rule, many: number, since: (at: number) => number) => ("all" in rule ? 0 : "n" in rule ? Math.min(rule.n, many) : Math.max(Math.min(1, many), Math.min(many, since(Date.parse(rule.before)))));
const sparedOf = (rule: Rule, files: number, newest: () => string | undefined) => Number("days" in rule && files > 0 && Date.parse(newest()!) < Date.parse(rule.before)); // the newest one stays, see goes
function* planOf(pc: string, where: Where, rule: Rule): Generator<void, Plan> {
  let n = 0;
  const plan: Plan = { kept: 0, files: 0, size: 0, lost: 0, spared: 0, stores: 0, mark: "", cards: [] }, hash = createHash("sha256"), stores = new Set<string>();
  const add = (id: string, of: number, stay: number, size: number) => { plan.kept += stay; if (stay === of) return; plan.files += of - stay; plan.size += size; plan.cards.push({ id, stay, of }); hash.update(`${id} ${of} ${stay};`); };
  for (const job of cardsOn(pc)) {
    if (!(++n % 50)) yield;
    if (where === "copies") {
      let of = 0, stay = 0, size = 0;
      for (const { store, files } of copiesOf(job)) { const left = staysOf(rule, files.length, (at) => files.filter((e) => Date.parse(e.at) >= at).length); of += files.length; stay += left; if (left < files.length) stores.add(store.id); plan.spared += sparedOf(rule, files.length, () => files[0].at); for (const e of files.slice(left)) size += e.size ?? 0; }
      add(job.id, of, stay, size);
    } else if (isLost(job)) plan.lost++;
    else { const log = logOf(job.id)!, of = job.count ?? 0, stay = staysOf(rule, of, (at) => log.keptFrom(of, at)); if (stay === 1) plan.spared += sparedOf(rule, of, () => log.keptPart(of, 0, 1)[0]?.at); if (stay < of) stores.add(diskOf(job)); add(job.id, of, stay, log.keptSize(of) - log.keptSize(stay)); }
  }
  plan.stores = stores.size;
  plan.mark = hash.digest("base64url");
  return plan;
}

export class Cleans {
  readonly tickets = new Map<string, Ticket>();
  readonly by = new Map<string, Mine>(); // by the PC: what goes on, or went last
  end() { for (const { sums } of this.by.values()) sums.over = true; this.by.clear(); this.tickets.clear(); }
}

// counts: only the numbers, nothing is going to be deleted yet.
export function* cleanPreview(pc: string, where: Where, rule: Rule, free: boolean, counts: boolean): Generator<void, PreviewSums> {
  const { kept, files, size, lost, spared, stores, mark } = yield* planOf(pc, where, rule), sums = { kept, files, size, lost, spared, stores, mark }, its = { where, ...(free && { free }) };
  if (counts) return { token: "", ...its, sums: { ...sums, mark: "", synced: 0 } };
  const { tickets } = w.tasks.cleans, token = ("all" in rule ? allPrefix(where) : "days" in rule ? dayPrefix(where, rule.days) : where + ":") + `${OURS}plan-${++w.made.tasks}`;
  if (tickets.size >= TICKETS) tickets.delete(tickets.keys().next().value!);
  tickets.set(token, { pc, where, rule, mark: sums.mark });
  return { token, ...its, sums: { ...sums, synced: 0 } };
}
// The same files go that were told of, or none.
export function* cleanBegin(pc: string, ticket: Ticket): Generator<void, TaskSums> {
  const { where, rule } = ticket, plan = yield* planOf(pc, where, rule), world = w;
  if (ticket.pc !== pc || plan.mark !== ticket.mark) throw new Error("백업이나 선택 범위가 변경됨. 다시 확인 필요");
  if (!plan.files) throw new Error("삭제할 백업 파일 선택 필요");
  if (isCleaning(pc)) throw new Error(BUSY);
  const sums: TaskSums = { id: `${OURS}task-${++w.made.tasks}`, over: false, stops: true, of: plan.files, gone: 0, failed: 0, bytes: 0, why: [] };
  const each = Math.max(1, Math.ceil((plan.cards.length * TURN) / WHOLE));
  let next = 0, told = Date.now();
  const mine: Mine = { sums };
  const some = () => world.run(() => {
    if (sums.over) return;
    for (const until = Math.min(next + each, plan.cards.length); next < until; next++) {
      const one = plan.cards[next], { gone, bytes, why } = where === "copies" ? copiesGo(one.id, rule) : filesGo(one.id, one.stay, one.of);
      sums.gone += gone; sums.bytes += bytes; sums.failed += one.of - one.stay - gone;
      if (why && !sums.why.includes(why)) sums.why.push(why);
    }
    sums.over = next === plan.cards.length;
    // All of it is reckoned anew each time it is told of.
    if (sums.over) mine.at = new Date().toISOString();
    if (sums.over || Date.now() - told > TELL) { told = Date.now(); stir(pc); } else w.jobs.changed(pc);
  });
  w.stores.operations.add({ pc, act: "delete" }, () => {
    const { at } = mine;
    return { count: sums.of, share: (sums.gone + sums.failed) / sums.of, ended: at ? { good: !sums.failed && !sums.stopped, text: sums.stopped ? "취소됨" : sums.why[0] ?? "", at } : undefined };
  });
  stir(pc, true);
  const go = () => { if (!sums.over) setTimeout(() => void inTurn(some).then(go), TURN); };
  go();
  w.tasks.cleans.by.set(pc, mine);
  return structuredClone(sums);
}
export const BUSY = "다른 백업 파일 삭제 중. 끝난 뒤 가능";
export const isCleaning = (pc: string) => w.tasks.cleans.by.get(pc)?.sums.over === false;
export function cleanStop(pc: string) { const mine = w.tasks.cleans.by.get(pc)!; if (!mine.sums.over) { Object.assign(mine.sums, { over: true, stopped: true }); mine.at = new Date().toISOString(); stir(pc, true); } }

type Went = { gone: number; bytes: number; why?: string };
// Only the newest so many stay. of: how many there were when it was asked: what was made since stays too.
function filesGo(id: string, stay: number, of: number): Went {
  const job = w.jobs.get(id);
  if (!job) return { gone: 0, bytes: 0, why: "없는 백업" };
  if (isBusy(job)) return { gone: 0, bytes: 0, why: "백업 중에는 백업 파일 삭제 불가" };
  const log = logOf(id)!, count = job.count ?? 0, left = Math.min(count, stay + Math.max(0, count - of)), size = log.keptSize(count), n = w.jobs.plain(id);
  if (faultOf(job).changed?.length) return oneByOne(job, log.keptPart(count, left, count));
  if (n < 0) {
    log.cut(count, left);
    change(id, { count: left, log: log.latest(job.log.length) });
  } else trim(n, left);
  const now = logOf(id)!;
  return { gone: count - left, bytes: size - now.keptSize(left) };
}
// A few that are not as the backup left them are among them: these are never deleted.
function oneByOne(job: JobView, files: LogEntry[]): Went {
  const went: Went = { gone: 0, bytes: 0 };
  for (const e of files) { const name = fileOf(e.message)!; if (faultOf(job).changed!.includes(name)) went.why = "백업할 때와 내용이 다름. 삭제 안 함"; else { removeKept(job, name); went.gone++; went.bytes += e.size ?? 0; } }
  return went;
}
// Of a card by the rule nothing is kept but how many are left of the files from before, and which of the later ones are gone.
function trim(n: number, left: number) {
  const { cards } = w.jobs.rule!, i = n % cards, small = w.jobs.smallOf(Math.floor(n / cards));
  for (const k of small.of(i)) { const { ok, gone } = endOf(small.how[k]); if (!ok || gone) continue; if (left > 0) left--; else small.how[k] |= ENDS.gone; }
  (small.stay ??= new Int32Array(cards).fill(-1))[i] = left;
  small.rev++;
}
function copiesGo(id: string, rule: Rule): Went {
  const job = w.jobs.get(id), went: Went = { gone: 0, bytes: 0 };
  if (!job) return { ...went, why: "없는 백업" };
  if (isBusy(job)) return { ...went, why: "백업 중에는 백업 파일 삭제 불가" };
  const stayOf = (files: LogEntry[]) => staysOf(rule, files.length, (at) => files.filter((e) => Date.parse(e.at) >= at).length), all = copiedOf(id), n = w.jobs.plain(id);
  for (const files of Object.values(all)) for (const e of files.slice(stayOf(files))) { went.gone++; went.bytes += e.size ?? 0; }
  if (n < 0) {
    w.stores.copied.set(id, Object.fromEntries(Object.entries(all).map(([store, files]) => [store, files.slice(0, stayOf(files))])));
    change(id, { copies: (job.copies ?? 0) + 1 });
    return went;
  }
  const { cards } = w.jobs.rule!, i = n % cards, small = w.jobs.smallOf(Math.floor(n / cards)), gone = (small.copies ??= new Uint8Array(cards))[i];
  let bit = 0;
  for (const [store, files] of Object.entries(w.jobs.modelOf(n).copied)) { let left = stayOf(all[store]); for (let k = 0; k < files.length; k++, bit++) if (!(gone & (1 << bit)) && left-- <= 0) small.copies[i] |= 1 << bit; }
  small.rev++;
  return went;
}
