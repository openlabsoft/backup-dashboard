import { createHash, randomUUID } from "node:crypto";

// place, store: only of what lies in a copy store: the folder there, and what the store is called. Each copy store of a card is counted by itself.
export type Inventory = { name: string; at: string; last: boolean; stamp: string; place?: string };
export type Card = { id: string; name: string; store?: string; config: string; files: Inventory[]; reason?: string };
type Shown = Pick<Inventory, "at" | "name" | "place">;
// where: said again, for a page that asks a version which does not know of it.
export type Preview = { token: string; where?: string; cards: { id: string; name: string; store?: string; reason?: string; keep: Shown[]; remove: Shown[] }[] };
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const changed = "백업이나 선택 범위가 변경됨. 다시 미리보기 필요";

export function scope(n: unknown, ids: unknown, actual: string[]) {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) throw new Error("1 이상의 정수 입력 필요");
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || id.startsWith("virtual-")) ||
    new Set(ids).size !== ids.length || digest(ids.toSorted()) !== digest(actual.toSorted())) throw new Error(changed);
  return n;
}

export function plan(card: Card, n: number) {
  const files = card.files.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (new Set(files.map((f) => f.name)).size !== files.length || files.some((f, i) => !Number.isFinite(Date.parse(f.at)) || (i && Date.parse(f.at) === Date.parse(files[i - 1].at)))) throw new Error(changed);
  const visible = ({ name, at, place }: Inventory): Shown => ({ name, at, ...(place && { place }) });
  return { id: card.id, name: card.name, ...(card.store && { store: card.store }), reason: card.reason,
    keep: files.filter((f, i) => i < n || f.last || card.reason).map(visible),
    remove: files.filter((f, i) => i >= n && !f.last && !card.reason).map(visible) };
}

// Only the PC that read the inventory can redeem this one-use preview. No paths or credentials go to the browser.
const tickets = new Map<string, { expires: number; key: string }>();
export function preview(actor: string, cards: Card[], n: number): Preview {
  const token = randomUUID();
  const result = { token, cards: cards.map((card) => plan(card, n)) };
  if (tickets.size >= 64) tickets.delete(tickets.keys().next().value!);
  tickets.set(token, { expires: Date.now() + 300000, key: digest([actor, cards, n]) });
  return result;
}

export function confirmPlan(actor: string, cards: Card[], n: number, token: unknown, confirmed: unknown) {
  if (confirmed !== true || typeof token !== "string") throw new Error("삭제 확인 필요");
  const ticket = tickets.get(token);
  tickets.delete(token);
  if (!ticket || ticket.expires <= Date.now() || ticket.key !== digest([actor, cards, n])) throw new Error(changed);
  return cards.flatMap((card) => plan(card, n).remove.map(({ name, place }) => ({ job: card.id, name, ...(place && { place }) })));
}

export function verifyRemaining(expected: Card, actual: Card, n: number, name: string) {
  if (digest(expected) !== digest(actual) || !plan(actual, n).remove.some((f) => f.name === name)) throw new Error(changed);
}
