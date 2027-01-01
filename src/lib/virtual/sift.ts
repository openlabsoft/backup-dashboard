import type { JobView } from "../types";
import { TYPE_NAME } from "../names";
import { type Crowd, crowdOf, idOf, views } from "./crowd";
import { type Drawn, isBusy, pcOf, roomsOn, tallyOf, w } from "./world";

// Which virtual cards of the list are looked for: by words, or by how they are. The page does not have them all, so they are found here. The same as list-only.ts does with the real ones.
export type Only = "all" | "failed" | "busy" | "unset" | "off";
const ONLY: Only[] = ["all", "failed", "busy", "unset", "off"];
const BAD = ["failed", "retry", "disconnected", "space", "late"];
const isA = (job: JobView): number => {
  const busy = isBusy(job);
  return 1 | (!busy && BAD.includes(job.status) ? 2 : 0) | (busy ? 4 : 0) | (!busy && (job.draft || job.wrong?.length) ? 8 : 0) | (!job.enabled ? 16 : 0);
};
const plain = (text: string) => text.normalize("NFC").toLowerCase();

// What each card of a PC is, a bit for each of the choices. It stays for as long as nothing there is different.
const known = new WeakMap<object, Map<string, { rev: number; is: Uint8Array; ids: string[] | null }>>();
function sortsOn(pc: string) {
  const { jobs } = w, rev = w.revs.get(pc) ?? 0;
  let mine = known.get(jobs);
  if (!mine) known.set(jobs, mine = new Map());
  const had = mine.get(pc);
  if (had?.rev === rev) return had;
  const p = jobs.pcNumber(pc), its = pcOf(pc), own = jobs.owned(pc), many = jobs.on(pc);
  const tight = !!its && its.disks.some((disk) => { const { by } = tallyOf(pc), one = by.get(disk.id); return !!one && disk.total - disk.rest - one.used < one.most * 2; });
  const simple = p >= 0 && !tight && !own.size && !jobs.goneOn(p)?.size;
  const is = new Uint8Array(many);
  let ids: string[] | null = null;
  if (simple) {
    const { rule } = jobs, first = p * rule!.cards, small = jobs.small.get(p);
    for (let i = 0; i < many; i++) {
      const n = first + i, last = small ? small.newest(i) : -1, how = last >= 0 ? small!.how[last] & 0x7f : -1;
      is[i] = jobs.waits(n) || jobs.busy.has(idOf(n)) ? 1 | 4 : (last >= 0 ? how >= 2 : jobs.modelOf(n).job.status === "failed") ? 1 | 2 : 1;
    }
  } else {
    ids = [...jobs.ids(pc)];
    const show = its ? roomsOn(its) : (job: Drawn): JobView => job;
    ids.forEach((id, i) => { is[i] = isA(show(jobs.get(id)!)); });
  }
  const now = { rev, is, ids };
  mine.set(pc, now);
  return now;
}
// Whether the words are there: in the name or the kind of the card, or in the name of its PC.
function finder(typed: string) {
  const words = plain(typed).split(/\s+/).filter(Boolean).slice(0, 30), { rule } = w.jobs, cards = new Map<string, number>();
  const bitsOf = (text: string) => words.reduce((bits, word, i) => bits | (text.includes(word) ? 1 << i : 0), 0), all = (1 << words.length) - 1;
  const textOf = ({ name, type }: Pick<JobView, "name" | "type">) => plain(`${name} ${TYPE_NAME[type]} ${type}`);
  return (pc: string) => {
    const named = bitsOf(plain(pcOf(pc)?.name ?? "")), p = w.jobs.pcNumber(pc);
    if (!words.length || named === all) return () => true;
    return (id: string) => {
      const n = p >= 0 ? w.jobs.plain(id) : -1;
      if (n < 0) { const job = w.jobs.get(id)!; return (bitsOf(`${textOf(job)} ${plain(pcOf(pc)?.name ?? "")}`) & all) === all; }
      const name = rule!.nameOf(n);
      let bits = cards.get(name);
      if (bits === undefined) cards.set(name, bits = bitsOf(textOf({ name, type: w.jobs.modelOf(n).job.type })));
      return (bits | named) === all;
    };
  };
}
const pcsOf = ({ pcs, away, none }: Crowd) => { const on = new Set([...pcs, ...away]); return [...w.pcs.filter((pc) => on.has(pc)).map(({ id }) => id), ...(none ? [""] : [])]; };
const idAt = (pc: string, ids: string[] | null, i: number) => ids?.[i] ?? idOf(w.jobs.pcNumber(pc) * w.jobs.rule!.cards + i);

// How many there are of each sort among those with the words, and how many of the wanted sort on each PC.
export function* sift(off: string, typed: string, only: Only): Generator<void, { counts: Record<Only, number>; pcs: Record<string, number>; total: number }> {
  const has = finder(typed), counts = ONLY.map(() => 0), pcs: Record<string, number> = {}, bit = 1 << ONLY.indexOf(only), any = !typed.trim();
  let total = 0;
  for (const pc of pcsOf(crowdOf(off))) {
    const { is, ids } = sortsOn(pc), fits = has(pc), by = new Array<number>(32).fill(0);
    for (let i = 0; i < is.length; i++) if (any || fits(idAt(pc, ids, i))) by[is[i]]++;
    by.forEach((n, bits) => { if (n) ONLY.forEach((_, k) => { if (bits & (1 << k)) counts[k] += n; }); });
    const wanted = by.reduce((n, one, bits) => n + (bits & bit ? one : 0), 0);
    if (wanted) pcs[pc] = wanted;
    total += is.length;
    yield;
  }
  return { counts: Object.fromEntries(ONLY.map((id, i) => [id, counts[i]])) as Record<Only, number>, pcs, total };
}
const MOST = 100;
// The cards of one PC that are wanted, from the how manyth on.
export function cardsAt(pc: string, typed: string, only: Only, from: number): { ids: string[]; views: Record<string, JobView> } {
  const has = finder(typed)(pc), { is, ids } = sortsOn(pc), bit = 1 << ONLY.indexOf(only), any = !typed.trim(), found: string[] = [];
  let at = 0;
  for (let i = 0; i < is.length && found.length < MOST; i++) if (is[i] & bit) { const id = idAt(pc, ids, i); if ((any || has(id)) && at++ >= from) found.push(id); }
  return { ids: found, views: views(found) };
}
