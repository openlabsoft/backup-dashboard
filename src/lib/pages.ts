// The most that one answer holds of a list. What comes after that is asked for with `next`.
export const PAGE = 100;

export type Page<T> = { items: T[]; next?: string; total: number };
export type Timed = { id: string; at: string };

export const when = (at: string) => Date.parse(at) || 0;
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const inTime = (a: Timed, b: Timed) => when(b.at) - when(a.at) || byId(a.id, b.id); // the newest first

const WRONG = "다음 목록의 위치가 올바르지 않음";
function place(after: string) {
  const [, at, id] = /^(-?\d+) ([\s\S]+)$/.exec(after) ?? [];
  if (id === undefined) throw new Error(WRONG);
  return { at: Number(at), id };
}

// `next` tells the last one that was given, not how many: whatever comes or goes in between, none is given twice and none is left out.
// all: sorted as inTime() has it, or, with `up`, the oldest first.
export function pageOf<T extends Timed>(all: T[], after?: string, up = false): Page<T> {
  let from = 0;
  if (after) {
    const last = place(after);
    let to = all.length;
    while (from < to) {
      const mid = (from + to) >> 1, one = all[mid], by = up ? when(one.at) - last.at : last.at - when(one.at);
      if ((by || byId(one.id, last.id)) > 0) to = mid; else from = mid + 1;
    }
  }
  const items = all.slice(from, from + PAGE), end = items.at(-1);
  return { items, total: all.length, ...(end && from + PAGE < all.length && { next: `${when(end.at)} ${end.id}` }) };
}

// Of what has no time, by its id.
export function pageById<T>(all: T[], idOf: (one: T) => string, after?: string): Page<T> {
  const rest = all.map((one) => ({ one, id: idOf(one) })).filter(({ id }) => !after || id > after).sort((a, b) => byId(a.id, b.id));
  const items = rest.slice(0, PAGE);
  return { items: items.map(({ one }) => one), total: all.length, ...(rest.length > PAGE && { next: items[PAGE - 1].id }) };
}

// Numbers in an address: "1,2,3".
export function numbersOf(text: string | undefined, most: number): number[] {
  const all = text ? text.split(",").map(Number) : [];
  if (all.length > most || !all.every(Number.isSafeInteger)) throw new Error("기간이 올바르지 않음");
  return all;
}

// In an order of its own that people see, such as that of the cards. When the last one that was given is gone meanwhile it begins anew, with `again`: whoever puts the pages together leaves out what is already there.
export function pageInOrder<T>(all: T[], idOf: (one: T) => string, after?: string): Page<T> & { again?: true } {
  const last = after ? all.findIndex((one) => idOf(one) === after) : -1, from = last + 1, items = all.slice(from, from + PAGE);
  return { items, total: all.length, ...(from + PAGE < all.length && { next: idOf(items[items.length - 1]) }), ...(after && last < 0 && { again: true as const }) };
}
