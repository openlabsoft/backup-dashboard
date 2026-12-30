import { createHash } from "node:crypto";
import { covered, history, markedDrill, matchesTest, type TestCut, validFilter } from "./drill-log";
import type { through } from "./pcs";
import { addAct, read, update } from "./store";
import type { DrillRecord } from "./types";

type Send = typeof through;
type Snapshot = { records: DrillRecord[]; waits: string[]; left?: { job: string; bytes: number }[] };
const recent = new Map<string, Snapshot>();
export const forgetTests = (pc: string) => recent.delete(pc);
const invalid = "삭제 대상 확인 불가";

// A page may request every PC at once. Share only concurrent reads.
let reading: ReturnType<typeof read> | undefined;
const settings = () => reading ??= read().finally(() => { reading = undefined; });

// Keep only complete snapshots. Never replace a disconnected PC's list with a partial page.
async function fetchTests(pc: string, send: Send) {
  const snapshot: Snapshot = { records: [], waits: [] };
  let revision: string | undefined;
  for (;;) {
    const from = snapshot.records.length;
    const { status, body } = await send(pc, "view", "GET", `/api/drills?from=${from}&tests=1`, undefined);
    const page = body as Snapshot & { more: boolean; revision?: string };
    if (status !== 200 || !Array.isArray(page?.records) || (from && revision !== page.revision) || (page.more && !page.records.length)) throw new Error(invalid);
    revision = page.revision;
    snapshot.records.push(...page.records);
    snapshot.left ??= page.left;
    snapshot.waits = page.waits ?? [];
    if (!page.more) return snapshot;
  }
}

export async function remoteTests(pc: string, from: number, send: Send) {
  if (!pc || !(await settings()).pcs?.list.some((p) => p.id === pc)) throw new Error("없는 PC");
  let snapshot = recent.get(pc);
  if (!from || !snapshot) {
    try {
      snapshot = await fetchTests(pc, send);
      recent.set(pc, snapshot);
    } catch {
      snapshot = { records: snapshot?.records ?? [], waits: [], left: snapshot?.left };
    }
  }
  const cuts = (await settings()).testCuts?.filter((c) => c.pc === pc) ?? [];
  const shown = snapshot.records.filter((r) => !covered(r, cuts));
  const revision = createHash("sha256").update(JSON.stringify(shown.map((r) => r.id))).digest("hex");
  return { ...snapshot, revision, records: shown.slice(from, from + 2000), more: shown.length > from + 2000 };
}

type Selection = { pc: string; count: number; revision?: string };
export async function clearSelection(body: Record<string, unknown>, send: Send) {
  const { card, result } = body;
  const parts = body.parts as Selection[];
  if (typeof card !== "string" || typeof result !== "string" || !validFilter(card, result) ||
      !Array.isArray(parts) || !parts.length || parts.some((p) => !p || typeof p.pc !== "string" || !Number.isSafeInteger(p.count) || p.count < 0) ||
      new Set(parts.map((p) => p.pc)).size !== parts.length) throw new Error(invalid);
  const until = Date.now();
  const gone = await update(async (data) => {
    const known = new Set(data.pcs?.list.map((p) => p.id));
    let count = 0;
    for (const { pc, count: expected, revision } of parts) {
      const cut: TestCut = { pc, card, result, until };
      if (!pc) {
        const local = await history(data.removedTests), active = await markedDrill();
        const ids = local.records.filter((r) => r.id !== active?.id && matchesTest(r, cut)).map((r) => r.id);
        if (ids.length !== expected || (expected && local.revision !== revision)) throw new Error(invalid);
        if (ids.length) (data.removedTests ??= []).push(...ids);
      } else {
        if (!known.has(pc)) throw new Error(invalid);
        const cached = recent.get(pc);
        const previous = data.testCuts?.filter((c) => c.pc === pc) ?? [];
        const selected = cached?.records.filter((r) => matchesTest(r, cut) && !covered(r, previous)) ?? [];
        if (selected.length !== expected) throw new Error(invalid);
        // The hub's filter remains authoritative even when the peer cannot apply it.
        data.testCuts = (data.testCuts ?? []).filter((c) => c.pc !== pc || (card && c.card !== card) || (result && c.result !== result));
        data.testCuts.push({ ...cut, pending: true });
      }
      count += expected;
    }
    if (!count) throw new Error(invalid);
    addAct(data, null, `테스트 기록 ${count}개 삭제됨`, "did", undefined, { kind: "drill" });
    return count;
  });
  reading = undefined;
  for (const { pc } of parts) if (pc) void syncTests(pc, send);
  return { gone };
}

// Retry after a reconnect. Only acknowledge the exact rules that were sent.
export async function syncTests(pc: string, send: Send) {
  try {
    const cuts = (await settings()).testCuts?.filter((c) => c.pc === pc && c.pending);
    if (!cuts?.length) return;
    const { status, body } = await send(pc, "delete", "DELETE", "/api/drills/until", { cuts });
    if (status !== 200 || !Number.isSafeInteger((body as { gone?: number })?.gone)) return;
    await update((data) => {
      for (const c of data.testCuts ?? []) {
        if (c.pc === pc && cuts.some((s) => s.card === c.card && s.result === c.result && s.until === c.until)) delete c.pending;
      }
    });
  } catch { /* Disconnected or older peer. Its cutoff stays on the hub. */ }
}
