import { leftDrills, waitingDrills } from "./drill";
import { type DrillQuery, byTime, marksOfDrills, pageOfDrills, sumsOfDrills } from "./drill-lists";
import { testHistory } from "./drill-log";
import type { through } from "./pcs";
import { testsOf } from "./test-hub";

// The restore drills in pages. pc: another PC, whose records are kept here for when it is away; none for this one.
type Of = DrillQuery & { pc?: string };
type Send = typeof through;

export async function allDrills(pc: string | undefined, send: Send, fresh: boolean) {
  if (pc) { const { records, waits, left, revision } = await testsOf(pc, send, fresh); return { records: records.toSorted(byTime), waits, left, revision }; }
  const { records, revision } = await testHistory();
  return { records: records.sort(byTime), waits: waitingDrills(), left: undefined, revision };
}

export const drillsPage = async (of: Of, send: Send, after?: string) => pageOfDrills((await allDrills(of.pc, send, false)).records, of, after);

// fresh: another PC is asked anew. The other answers are of what it said then.
export async function drillSums({ pc, card, index }: Of, send: Send, fresh: boolean, after?: string) {
  const { records, waits, left, revision } = await allDrills(pc, send, fresh);
  return { ...sumsOfDrills(records, card, after, index === "yes"), revision, waits, ...(!after && { left: left ?? (pc ? [] : await leftDrills()) }) };
}

export const drillMarks = async (jobs: string[], { pc }: Of, send: Send) => ({ cards: marksOfDrills((await allDrills(pc, send, false)).records, jobs) });
