import type { Preview, Shown } from "./retention-sums";
import { createHash, randomUUID } from "node:crypto";
import { isPre } from "./pre";
import { allOf, allPrefix, byDays, dayPrefix, daysOf, goes, type Rule, type Where } from "./keep";

// place, store: only of what is counted by itself: the folder in a copy store or one of several places of a backup, and what it is called.
// lock: it stays, and is not counted for the number to keep.
// newest: the last one of all at its place, which the rule by the age spares, see marked.
// bytes: null while it is being measured. It is only shown, and does not make another plan.
export type Inventory = { name: string; at: string; last: boolean; stamp: string; place?: string; bytes?: number | null; lock?: true; newest?: true };
export type Card = { id: string; name: string; store?: string; config: string; files: Inventory[]; reason?: string };
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sure = (value: unknown) => digest(JSON.stringify(value, (key, one) => (key === "bytes" ? undefined : one)));
const changed = "백업이나 선택 범위가 변경됨. 다시 확인 필요";

export function scope(n: unknown, ids: unknown, actual: string[]) {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) throw new Error("1 이상의 정수 입력 필요");
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || id.startsWith("virtual-")) ||
    new Set(ids).size !== ids.length || digest(ids.toSorted()) !== digest(actual.toSorted())) throw new Error(changed);
  return n;
}

// Only the files that are listed on the page are looked at; the others stay and are not counted. By the card and the place, which is "first" for the only one of a card.
export type Listed = { job: string; place: string; names: string[] };
const keyOf = (job: string, place = "first") => JSON.stringify([job, place]);
export function listedIn(sent: unknown): Map<string, Set<string>> | undefined {
  if (sent === undefined) return;
  if (!Array.isArray(sent)) throw new Error(changed);
  const all = new Map<string, Set<string>>();
  for (const one of sent as Listed[]) {
    if (typeof one?.job !== "string" || typeof one.place !== "string" || !Array.isArray(one.names) || !one.names.length || one.names.some((name) => typeof name !== "string") || all.has(keyOf(one.job, one.place))) throw new Error(changed);
    all.set(keyOf(one.job, one.place), new Set(one.names));
  }
  return all;
}
// listed: only of these and of the locked ones, which are not listed: the page leaves out what is not as the backup left it.
export function marked(card: Card, listed?: Map<string, Set<string>>): Card {
  const newest = card.files.filter((f) => !isPre(f.name) && (!listed || f.lock || listed.get(keyOf(card.id, f.place))?.has(f.name))).reduce<Inventory | undefined>((a, b) => (a && Date.parse(a.at) >= Date.parse(b.at) ? a : b), undefined);
  return newest ? { ...card, files: card.files.map((f) => (f === newest ? { ...f, newest: true } : f)) } : card;
}
export const narrow = (card: Card, listed?: Map<string, Set<string>>): Card => (listed ? { ...card, files: card.files.filter((f) => listed.get(keyOf(card.id, f.place))?.has(f.name)) } : card);
// All that is listed has to be there, or the page shows something that is not so any more. Cards of which nothing is listed are left out.
export function onlyListed(cards: Card[], listed?: Map<string, Set<string>>): Card[] {
  if (!listed) return cards;
  const jobs = new Set([...listed.keys()].map((key) => (JSON.parse(key) as string[])[0])), found = cards.map((card) => narrow(card, listed)).filter((card) => card.files.length || (card.reason && jobs.has(card.id)));
  const lost = new Set(found.filter((card) => card.reason).map((card) => card.id)), there = new Set(found.flatMap((card) => card.files.map((f) => `${keyOf(card.id, f.place)} ${f.name}`)));
  for (const [key, names] of listed) if (!lost.has((JSON.parse(key) as string[])[0])) for (const name of names) if (!there.has(`${key} ${name}`)) throw new Error(changed);
  return found;
}

// Which backups go, as it was chosen on the page for the disks.
export function ruleOf(body: Record<string, unknown>, actual: string[], apply = false): Rule {
  const days = daysOf(body);
  if (allOf(body)) { scope(1, body.ids, actual); return { all: true }; }
  if (days === undefined) return { n: scope(body.n, body.ids, actual) };
  scope(1, body.ids, actual);
  // Reuse the preview's exact instant, even if another backup crossed the boundary while confirming.
  const before = apply && typeof body.token === "string" && tickets.get(body.token)?.before;
  return before ? { days, before } : byDays(days);
}

// `rule`: a number keeps that many and always the last good one; a rule does only what it says.
export function plan(card: Card, rule: number | Rule) {
  const files = card.files.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (new Set(files.map((f) => f.name)).size !== files.length || files.some((f, i) => !Number.isFinite(Date.parse(f.at)) || (i && Date.parse(f.at) === Date.parse(files[i - 1].at)))) throw new Error(changed);
  const visible = ({ name, at, place, bytes }: Inventory): Shown => ({ name, at, ...(place && { place }), ...(bytes !== undefined && { bytes }) });
  const nth = new Map(files.filter((f) => !f.lock).map((f, i) => [f, i]));
  const spared = (f: Inventory) => !card.reason && !f.lock && !!f.newest && typeof rule !== "number" && "days" in rule && goes(f.at, nth.get(f)!, rule);
  const stays = (f: Inventory) => !!card.reason || !!f.lock || spared(f) || (typeof rule === "number" ? nth.get(f)! < rule || f.last : !goes(f.at, nth.get(f)!, rule));
  return { id: card.id, name: card.name, ...(card.store && { store: card.store }), reason: card.reason, ...(files.some(spared) && { spared: true as const }),
    keep: files.filter(stays).map(visible),
    remove: files.filter((f) => !stays(f)).map(visible) };
}

// Only the PC that read the inventory can redeem this one-use preview. No paths or credentials go to the browser.
const tickets = new Map<string, { expires: number; key: string; before?: string }>();
export function preview(actor: string, cards: Card[], n: number | Rule, where?: Where, spot?: string): Preview {
  const age = typeof n !== "number" && "days" in n ? n : undefined;
  const token = (where && typeof n !== "number" && "all" in n ? allPrefix(where) : where && age ? dayPrefix(where, age.days) : where ? where + ":" : "") + randomUUID();
  const result = { token, cards: cards.map((card) => plan(card, n)) };
  if (tickets.size >= 64) tickets.delete(tickets.keys().next().value!);
  tickets.set(token, { before: age?.before, expires: Date.now() + 300000, key: sure([actor, where, spot, cards, n]) });
  return result;
}

export function confirmPlan(actor: string, cards: Card[], n: number | Rule, token: unknown, confirmed: unknown, where?: Where, spot?: string) {
  if (confirmed !== true || typeof token !== "string") throw new Error("삭제 확인 필요");
  const ticket = tickets.get(token);
  tickets.delete(token);
  if (!ticket || ticket.expires <= Date.now() || ticket.key !== sure([actor, where, spot, cards, n])) throw new Error(changed);
  return cards.flatMap((card) => plan(card, n).remove.map(({ name, place }) => ({ job: card.id, name, ...(place && { place }) })));
}

export function verifyRemaining(expected: Card, actual: Card, n: number | Rule, name: string) {
  if (sure(expected) !== sure(actual) || !plan(actual, n).remove.some((f) => f.name === name)) throw new Error(changed);
}
