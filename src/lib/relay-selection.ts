import { fileTotals, fewer, type PhoneBar, phoneStats, rowsIn, type Sides } from "./relay-read";
import { joinStored } from "./stored-log";

type SelectedPc = { id: string; name: string; connected: boolean };
type Stats = Awaited<ReturnType<typeof phoneStats>>["data"];
type Result = { page: number; pages: number; total: number; data: object[] | Stats; count?: number; size?: number | null; account?: string; sides?: Sides; rows?: number };
type ReadPage = (pc: string, page: number) => Promise<Result>;
type Row = { at?: string | null; state?: string; failed?: number };
const rowsOf = ({ data }: Result): Row[] => Array.isArray(data) ? data : data.cards;
const earliest = (a?: string, b?: string) => (a && b ? (a < b ? a : b) : a ?? b);
// How many PCs cannot tell it. One with an older version does not even say so.
const without = (value: Stats, key: "outWithout" | "storedWithout") => ((value as Partial<Stats>).charts ? value[key] ?? 0 : 1);
// An older PC answered without them.
export class NoSides extends Error {}
function sidesOf(all: Result[]) {
  const whole = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0;
  const side = (one: "backup" | "permanent") => {
    const its = all.map(({ sides }) => sides![one]), stores = its.some(s => s.stores !== undefined);
    return { count: its.reduce((n, s) => n + whole(s.count), 0), size: its.reduce((n, s) => n + whole(s.size), 0), ...(stores && { stores: its.reduce((n, s) => n + whole(s.stores), 0) }) };
  };
  return { sides: { backup: side("backup"), permanent: side("permanent") } };
}

export function requestedIds({ pc, pcs, not }: Record<string, unknown>): string[] | undefined {
  if ([pc, pcs, not].filter(value => value !== undefined).length > 1) throw Error();
  const ids = pc !== undefined ? [pc] : not !== undefined ? not : pcs;
  if (ids === undefined) return;
  if (!Array.isArray(ids) || ids.length > 50 || ids.some(id => typeof id !== "string")) throw Error();
  return ids;
}

export function origin(pc: Pick<SelectedPc, "id" | "name">) {
  return { pc: pc.id, pcName: pc.name };
}
export function partial(pcs: SelectedPc[]) {
  const cut = pcs.filter(pc => !pc.connected).map(pc => pc.id);
  return { cut, partial: cut.length > 0 };
}

type Source = { pc: SelectedPc; first: Result; rows: Row[]; page: number; index: number };
function compare(a: Row, b: Row) {
  return Number(b.state === "running") - Number(a.state === "running") ||
    (b.failed ?? 0) - (a.failed ?? 0) ||
    (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0);
}

// Merge already sorted pages. Only a PC whose page was consumed needs another request.
async function merged(sources: Source[], read: ReadPage, skip: number, grouped: boolean, size: number) {
  const rows = [];
  if (grouped || sources.length === 1) {
    // Card and store groups keep dashboard order within each PC.
    for (const source of sources) {
      const { first, pc } = source;
      if (skip >= first.total) { skip -= first.total; continue; }
      // An older PC can have fewer on a page than it was asked for. The first of several is full.
      const step = first.pages > 1 ? rowsOf(first).length || size : Math.max(1, first.total);
      let page = Math.floor(skip / step) + 1;
      do {
        const result = page === 1 ? first : await read(pc.id, page);
        for (const row of rowsOf(result).slice(skip % step)) {
          rows.push({ ...row, ...origin(pc) });
          if (rows.length === size) return rows;
        }
        skip = 0;
      } while (++page <= first.pages);
    }
    return rows;
  }
  while (rows.length < size) {
    let best: Source | undefined;
    for (const source of sources) {
      const row = source.rows[source.index];
      if (row && (!best || compare(row, best.rows[best.index]) < 0)) best = source;
    }
    if (!best) break;
    const row = best.rows[best.index++];
    if (skip) skip--;
    else rows.push({ ...row, ...origin(best.pc) });
    if (rows.length < size && best.index === best.rows.length && best.page < best.first.pages) {
      best.rows = rowsOf(await read(best.pc.id, ++best.page));
      best.index = 0;
    }
  }
  return rows;
}

export async function combined(pcs: SelectedPc[], request: Record<string, unknown>, read: ReadPage) {
  const { page, what, by, card, store } = request, size = rowsIn(request.rows), told = request.rows !== undefined && { rows: size }, sided = request.side !== undefined || request.lines !== undefined;
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1) throw Error();
  if (pcs.length === 1 && pcs[0].connected) {
    const result = await read(pcs[0].id, page);
    if (sided && !result.sides) throw new NoSides();
    const named = (row: object) => ({ ...row, ...origin(pcs[0]) });
    const data = Array.isArray(result.data) ? result.data.map(named) : {
      ...result.data, cards: result.data.cards.map(named), reasons: result.data.reasons.map(named),
    };
    if (!told || result.rows === size) return { ...result, ...(sided && sidesOf([result])), data, ...partial(pcs) };
  }
  const sources = await Promise.all(pcs.filter(p => p.connected).map(async pc => {
    const first = await read(pc.id, 1);
    return { pc, first, rows: rowsOf(first), page: 1, index: 0 };
  }));
  if (sided && sources.some(({ first }) => !first.sides)) throw new NoSides();
  const total = sources.reduce((n, s) => n + s.first.total, 0);
  const pages = Math.max(1, Math.ceil(total / size));
  if (page > pages) throw Error();
  const meta = { page, pages, total, ...told, ...partial(pcs) };
  const grouped = what === "files" && by !== "file" && card === undefined && store === undefined;
  const data = fewer(await merged(sources, read, (page - 1) * size, grouped, size), told ? size : undefined);
  const account = sources.length === 1 ? sources[0].first.account : undefined;
  if (what === "files") return { ...meta, ...(account && { account }), ...(sided && sidesOf(sources.map(({ first }) => first))), data, ...fileTotals(sources.map(({ first }) => ({ count: first.count ?? 0, size: first.size ?? null }))) };
  if (what !== "stats") return { ...meta, data };

  const stats = sources.map(({ first, pc }) => {
    if (Array.isArray(first.data)) throw Error();
    return { pc, value: first.data };
  });
  const sum = (await phoneStats([], 1, request.span, undefined, undefined, request.running === true, request.away)).data;
  if (stats.length) sum.bars = stats[0].value.bars.map(({ from }): PhoneBar => ({ from, ok: 0, failed: 0 }));
  for (const key of ["outWithout", "storedWithout"] as const) {
    const many = stats.reduce((n, { value }) => n + without(value, key), 0);
    if (many) sum[key] = many; else delete sum[key];
  }
  for (const { value } of stats) {
    if (value.more) sum.more = true;
    sum.ok += value.ok;
    sum.failed += value.failed;
    sum.before.ok += value.before.ok;
    sum.before.failed += value.before.failed;
    sum.size += value.size;
    sum.reasonsTotal += value.reasonsTotal;
    for (const key of ["outSince", "storedSince"] as const) { const day = earliest(sum[key], value[key]); if (day) sum[key] = day; }
    value.bars.forEach((bar, index) => {
      sum.bars[index].ok += bar.ok;
      const to = sum.bars[index], stored = joinStored(to.stored, bar.stored);
      to.failed += bar.failed;
      for (const key of ["size", "ms", "timed", "out", "outSize"] as const) if (bar[key]) to[key] = (to[key] ?? 0) + bar[key];
      if (stored) to.stored = stored;
    });
  }
  const reasons = stats.flatMap(({ pc, value }) => value.reasons.map(reason => ({ ...reason, ...origin(pc) })))
    .sort((a, b) => b.count - a.count).slice(0, 5);
  return { ...meta, data: { ...sum, cards: data, reasons } };
}
