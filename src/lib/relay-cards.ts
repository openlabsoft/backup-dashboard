import { createHash } from "node:crypto";
import { part, rowsIn } from "./relay-read";
import { origin, requestedIds } from "./relay-selection";

// A phone whose app says so has only the first cards of each PC in its state, with the sums of all of them. The others it reads page by page.
type Card = { id: string; state: string; virtual?: boolean; success?: string | null; eggKeep?: number };
type Pc<C extends Card> = { id: string; name: string; cards: C[] };
export const FIRST = 10;

// Another one when something of any card of that PC is another.
const revOf = (cards: Card[]) => createHash("sha256").update(JSON.stringify(cards)).digest("base64url").slice(0, 12);

function statesOf(cards: Card[]) {
  const states: Record<string, number> = {};
  for (const { state } of cards) states[state] = (states[state] ?? 0) + 1;
  return states;
}

// cardBusy: the cards whose backup is under way or queues; cardReal: the same without what is virtual, and when the last backup of those went well
export function firstCards<C extends Card, P extends Pc<C>>(pcs: P[], busy: (pc: string) => string[]) {
  return pcs.map((pc) => {
    const real = pc.cards.filter((card) => !card.virtual), success = real.flatMap((card) => card.success ?? []).sort().at(-1);
    return { ...pc, cards: pc.cards.slice(0, FIRST), cardCount: pc.cards.length, cardStates: statesOf(pc.cards), cardReal: { count: real.length, states: statesOf(real), ...(success && { success }) },
      cardBusy: busy(pc.id), cardRev: revOf(pc.cards) };
  });
}

// Rows of other lists tell of their card what the phone may not have: whether it is virtual, and for files how it stands and how many it keeps.
export function withCards<R extends object>(result: R, what: unknown, pcs: Pc<Card>[]): R {
  if (what !== "files" && what !== "recent" && what !== "stats" || !("data" in result) || !result.data) return result;
  const known = new Map(pcs.flatMap((pc) => pc.cards.map((card) => [pc.id + " " + card.id, card] as const)));
  const add = (row: { pc?: string; id?: string; card?: string; cardId?: string }) => {
    const card = known.get(row.pc + " " + (what === "files" ? row.cardId ?? row.id : row.card ?? row.id));
    return card ? { ...row, ...(card.virtual && { virtual: true }), ...(what === "files" && { cardState: card.state, ...(card.eggKeep !== undefined && { eggKeep: card.eggKeep }) }) } : row;
  };
  const data: object = result.data;
  if (Array.isArray(data)) return { ...result, data: data.map(add) };
  return "cards" in data && Array.isArray(data.cards) ? { ...result, data: { ...data, cards: data.cards.map(add) } } : result;
}

// The cards as they are in the state, in the same order. card: only that one.
export function cardsPage<C extends Card, P extends Pc<C>>(all: P[], request: Record<string, unknown>) {
  const { page, rows, card } = request, ids = requestedIds(request);
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1 || card !== undefined && typeof card !== "string") throw Error();
  const pcs = ids === undefined ? all : all.filter((pc) => ids.includes(pc.id) === (request.not === undefined));
  const found = pcs.flatMap((pc) => pc.cards.filter((one) => card === undefined || one.id === card).map((one) => ({ ...one, ...origin(pc) })));
  return { ...part(found, page, rowsIn(rows)), rows: rowsIn(rows), revs: Object.fromEntries(pcs.map((pc) => [pc.id, revOf(pc.cards)])) };
}
