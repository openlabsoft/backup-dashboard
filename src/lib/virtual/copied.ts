import type { Stored } from "../stored-log";
import type { LogEntry } from "../types";

// What lay in the permanent stores of virtual cards at the end of each span. A copy is taken to lie there since its backup was made. Null for what is still to come.
export const noCopies = (edges: number[], now = Date.now()) => edges.slice(1).map((_, i): Stored | null => (edges[i] > now ? null : { n: 0, size: 0, sure: true }));
export function addCopies(all: (Stored | null)[], copied: Record<string, LogEntry[]>, edges: number[], times = 1) {
  for (const { at, size = 0 } of Object.values(copied).flat()) {
    const made = Date.parse(at);
    all.forEach((one, i) => { if (one && made < edges[i + 1]) { one.n += times; one.size += size * times; } });
  }
}
