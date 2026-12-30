import { createHash, randomUUID } from "node:crypto";
import { goes, type Rule, yearsAgo } from "./keep";

// place, store: only of what is counted by itself: the folder in a copy store or one of several places of a backup, and what it is called.
// bytes: null while it is being measured. It is only shown, and does not make another plan.
export type Inventory = { name: string; at: string; last: boolean; stamp: string; place?: string; bytes?: number | null };
export type Card = { id: string; name: string; store?: string; config: string; files: Inventory[]; reason?: string };
type Shown = Pick<Inventory, "at" | "name" | "place" | "bytes">;
// where: said again, for a page that asks a version which does not know of it.
export type Preview = { token: string; where?: string; free?: true; cards: { id: string; name: string; store?: string; reason?: string; keep: Shown[]; remove: Shown[] }[] };
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sure = (value: unknown) => digest(JSON.stringify(value, (key, one) => (key === "bytes" ? undefined : one)));
const changed = "백업이나 선택 범위가 변경됨. 다시 미리보기 필요";

export function scope(n: unknown, ids: unknown, actual: string[]) {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) throw new Error("1 이상의 정수 입력 필요");
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || id.startsWith("virtual-")) ||
    new Set(ids).size !== ids.length || digest(ids.toSorted()) !== digest(actual.toSorted())) throw new Error(changed);
  return n;
}

// Which backups go, as it was chosen on the page for the disks.
export function ruleOf(body: Record<string, unknown>, actual: string[]): Rule {
  if (body.before === undefined) return { n: scope(body.n, body.ids, actual) };
  scope(1, body.ids, actual);
  // The clock of the PC that asks can be another one.
  const at = typeof body.before === "string" ? Date.parse(body.before) : NaN;
  if (!(at <= Date.parse(yearsAgo(1)) + 2 * 86400000)) throw new Error("1 이상의 정수 입력 필요");
  return { before: new Date(at).toISOString() };
}

// `rule`: a number keeps that many and always the last good one; a rule does only what it says.
export function plan(card: Card, rule: number | Rule) {
  const files = card.files.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (new Set(files.map((f) => f.name)).size !== files.length || files.some((f, i) => !Number.isFinite(Date.parse(f.at)) || (i && Date.parse(f.at) === Date.parse(files[i - 1].at)))) throw new Error(changed);
  const visible = ({ name, at, place, bytes }: Inventory): Shown => ({ name, at, ...(place && { place }), ...(bytes !== undefined && { bytes }) });
  const stays = (f: Inventory, i: number) => !!card.reason || (typeof rule === "number" ? i < rule || f.last : !goes(f.at, i, rule));
  return { id: card.id, name: card.name, ...(card.store && { store: card.store }), reason: card.reason,
    keep: files.filter(stays).map(visible),
    remove: files.filter((f, i) => !stays(f, i)).map(visible) };
}

// Only the PC that read the inventory can redeem this one-use preview. No paths or credentials go to the browser.
const tickets = new Map<string, { expires: number; key: string }>();
export function preview(actor: string, cards: Card[], n: number | Rule): Preview {
  const token = randomUUID();
  const result = { token, cards: cards.map((card) => plan(card, n)) };
  if (tickets.size >= 64) tickets.delete(tickets.keys().next().value!);
  tickets.set(token, { expires: Date.now() + 300000, key: sure([actor, cards, n]) });
  return result;
}

export function confirmPlan(actor: string, cards: Card[], n: number | Rule, token: unknown, confirmed: unknown) {
  if (confirmed !== true || typeof token !== "string") throw new Error("삭제 확인 필요");
  const ticket = tickets.get(token);
  tickets.delete(token);
  if (!ticket || ticket.expires <= Date.now() || ticket.key !== sure([actor, cards, n])) throw new Error(changed);
  return cards.flatMap((card) => plan(card, n).remove.map(({ name, place }) => ({ job: card.id, name, ...(place && { place }) })));
}

export function verifyRemaining(expected: Card, actual: Card, n: number | Rule, name: string) {
  if (sure(expected) !== sure(actual) || !plan(actual, n).remove.some((f) => f.name === name)) throw new Error(changed);
}
