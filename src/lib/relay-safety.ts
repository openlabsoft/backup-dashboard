import { disksAnswer } from "./virtual/disks";
import type { World } from "./virtual/world";
import { drillsMark } from "./drill-log";
import { FIXED } from "./fixed";
import { list } from "./job-list";
import { type Lodger, lodgersHere } from "./lodgers";
import { type Lying, lyingOf } from "./lying";
import { cardEggs } from "./recent-eggs";
import { countsOf } from "./relay-eggs";
import { safe } from "./relay-read";
import { digest } from "./retention";
import { type Kind, liesOf, type Lies, newestGood, type Row, safetyOf, type Level } from "./safety";
import { historyMark, shared, type Data } from "./store";
import type { JobView } from "./types";

// How safe each card is, for the phone: told as on the page, see Safety.tsx there.
export type Told = { found: Lies[]; gaps: Kind[] }; // what the PC of a card knows by itself. Only the others know what lies there
type PhoneRow = { state: Row["state"]; at: { title: string; at?: string }[]; more?: number }; // more: so many stores besides those in `at`
export type PhoneSafety = { level: Level; files: boolean } & Record<Kind, PhoneRow>;
export type Other = { name: string; lodgers?: Map<string, Lodger[]> }; // none: it did not say what lies there
const MOST = 3; // stores in a line, as on the page

// The files are looked at again only when a backup, a test or a place is another one, and never waited for.
type Newest = Map<string, { at?: string }>; // of each line of a card the newest that can be restored
type Looked = { cards: Map<string, Newest>; lodgers: Lodger[] };
let known: Looked | undefined, mark = "", work: Promise<void> | undefined;
const newestOf = (lines: Lying[]): Newest => new Map(lines.flatMap(({ id, eggs }) => { const one = newestGood(eggs); return one ? [[id, { at: one.at }]] : []; }));
async function look(jobs: JobView[]): Promise<Looked> {
  const [cards, lodgers] = await Promise.all([cardEggs(new Set(jobs.map((job) => job.id)), true), lodgersHere()]);
  return { cards: new Map([...cards].map(([id, { job, eggs }]) => [id, newestOf(lyingOf(job, eggs, { count: Infinity }))])), lodgers };
}

// Of the cards and the stores of this PC. Nothing until it was looked at once. wait: for the tests.
export async function ownSafety(d: Data, wait = false): Promise<{ safety?: Record<string, Told>; lodgers?: Lodger[] }> {
  const jobs = (await list(d)).filter((job) => !job.draft), history = await historyMark(jobs.map((job) => job.id));
  const now = digest([Math.floor(Date.now() / FIXED.original), history, d.jobs.map((job) => [job, countsOf(d, job)]), await drillsMark(), jobs.map((job) => job.placeIssues?.map((one) => one.id)), d.depots, d.cardClouds, d.guests]);
  if (now !== mark && !work) {
    mark = now;
    work = look(jobs).then((its) => { known = its; work = undefined; shared.changed?.(); }, (e) => { mark = ""; work = undefined; console.error("safety not looked at", (e as Error).message); }); // tried again the next time
  }
  if (wait) await work;
  if (!known) return {};
  const { cards, lodgers } = known;
  return { lodgers, safety: Object.fromEntries(jobs.flatMap((job): [string, Told][] => { const its = cards.get(job.id); return its ? [[job.id, liesOf(job, (id) => its.get(id))]] : []; })) };
}

// Only these fields may cross from a connected PC.
const KINDS: Kind[] = ["disk", "pc", "cloud"], SITS = ["same", "other", "away", "unknown"];
const cleanLies = ({ title, at, cloud, sits }: Lies): Lies => ({ title: String(title).slice(0, 100), ...(Number.isFinite(Date.parse(at ?? "")) && { at: new Date(at!).toISOString() }), ...(cloud === true && { cloud }), ...(SITS.includes(sits!) && { sits }) });
export const peerTold = (its?: Told): Told | undefined => (Array.isArray(its?.found) && Array.isArray(its.gaps) ? { found: its.found.slice(0, 100).map(cleanLies), gaps: KINDS.filter((kind) => its.gaps.includes(kind)) } : undefined);
export const byCard = (all?: Lodger[]) => (Array.isArray(all) ? Map.groupBy(all, (one) => one.job) : undefined);

// One card, with what lies on the other PCs.
export function phoneSafety(card: string, own: Told | undefined, others: Other[]): { safety?: PhoneSafety } {
  if (!own) return {};
  const found = own.found.map((one) => ({ ...one, title: safe(one.title, "저장소") })), gaps = new Set(own.gaps);
  for (const { name, lodgers } of others) {
    if (!lodgers) gaps.add("pc");
    for (const one of lodgers?.get(card) ?? []) { const { title, ...its } = cleanLies(one); found.push({ ...its, title: `${name} ${safe(title, "영구 저장소")}`, ...(!its.cloud && { sits: "away" as const }) }); }
  }
  const { level, rows, files } = safetyOf(found, gaps);
  const row = ({ state, at }: Row): PhoneRow => ({ state, at: at.slice(0, MOST).map(({ title, at }) => ({ title, ...(at && { at }) })), ...(at.length > MOST && { more: at.length - MOST }) });
  return { safety: { level, files, disk: row(rows.disk), pc: row(rows.pc), cloud: row(rows.cloud) } };
}

// The virtual ones know everything at once.
export function virtualOthers(world: World, name: (text: string) => string) {
  const holding = new Set([...world.stores.guests].map((one) => one.pc)), none = new Map<string, Lodger[]>();
  const all = world.pcs.filter((pc) => !pc.online || holding.has(pc.id)).map((pc) => ({ id: pc.id, name: name(pc.name), lodgers: !pc.online ? undefined : byCard(disksAnswer(pc.id, "lodgers", new URLSearchParams()) as Lodger[]) ?? none }));
  return (pc: string): Other[] => all.filter((one) => one.id !== pc);
}
export function virtualTold(pc: string, job: JobView): Told | undefined {
  if (job.draft) return;
  const its = newestOf(disksAnswer(pc, "lying", new URLSearchParams({ card: job.id, count: "40" })) as Lying[]);
  return liesOf(job, (id) => its.get(id));
}
