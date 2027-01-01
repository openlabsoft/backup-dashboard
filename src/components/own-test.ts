import { drillUrl, loadTests } from "@/lib/test-selection";
import type { DrillRecord } from "@/lib/types";
import { ask } from "./ask";
import type { Page } from "@/lib/pages";
import { at } from "./me";
import { paged, query } from "./paged";

// The restore test that a window started, and no other: it ends with the window.
// A test is over when a new record of its card is there. One that began after it is somebody else's, or a regular one.
export type OwnTest = ReturnType<typeof ownTest>;
type Mine = { before?: Set<string>; sent: Promise<boolean>; end?: Promise<unknown> };
export function ownTest({ id, pc }: { id: string; pc?: string }, onOver: () => void) {
  let shut = false, mine: Mine | null = null;
  const seen = async () => (await paged<Page<DrillRecord>>(pc ?? "", `/api/drills/page${query({ card: id })}`, async () => {
    const items = (await loadTests((from, after) => ask(at(pc, drillUrl(from, after))))).records.filter((r) => r.job === id);
    return { items, total: items.length };
  })).items;
  const isOver = ({ before }: Mine, records: DrillRecord[]) => !!before && records.some((r) => r.job === id && !before.has(r.id));
  const send = (what: "now" | "stop", body?: unknown) => ask(at(pc, `/api/drills/${id}/${what}`), "POST", body);
  const over = (one: Mine | null) => { if (one && mine === one) { mine = null; onOver(); } };
  const start = async (one: Mine, body?: unknown) => {
    const before = new Set((await seen()).map((r) => r.id));
    if (shut) return false;
    await send("now", body);
    one.before = before;
    return true;
  };
  return {
    // From the press on, also while it waits for its turn. Not any more once it was told to stop.
    going: () => !!mine && !mine.end,
    look(records: DrillRecord[]) { if (mine && isOver(mine, records)) over(mine); },
    async now(body?: unknown) {
      if (shut) return;
      const one: Mine = { sent: Promise.resolve(false) };
      mine = one;
      one.sent = start(one, body);
      try { await one.sent; } catch (e) { over(one); throw e; }
    },
    async stop() {
      const one = mine, end = send("stop");
      if (one) one.end = end;
      try { await end; } catch (e) { if (one) one.end = undefined; throw e; }
      over(one);
    },
    async close() {
      shut = true;
      const one = mine;
      if (!one || !(await one.sent.catch(() => false))) return;
      if (await one.end?.then(() => true, () => false)) return;
      if (!isOver(one, await seen())) await send("stop");
    },
  };
}
