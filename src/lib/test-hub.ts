import { clearTests } from "./drill-log";
import type { through } from "./pcs";
import { addAct, read, update } from "./store";
import type { DrillRecord } from "./types";

type Send = typeof through;
type Snapshot = { records: DrillRecord[]; waits: string[]; left?: { job: string; bytes: number }[]; revision?: string };
const recent = new Map<string, Snapshot>();
export const forgetTests = (pc: string) => recent.delete(pc);
const invalid = "삭제 대상 확인 불가";

// Keep only complete snapshots. A disconnected PC's records stay in the list.
async function fetchTests(pc: string, send: Send) {
  const snapshot: Snapshot = { records: [], waits: [] };
  for (;;) {
    const from = snapshot.records.length;
    const { status, body } = await send(pc, "view", "GET", `/api/drills?from=${from}&tests=1`, undefined);
    const page = body as Snapshot & { more: boolean };
    if (status !== 200 || !Array.isArray(page?.records) || (from && snapshot.revision !== page.revision) || (page.more && !page.records.length)) throw new Error(invalid);
    snapshot.revision = page.revision;
    snapshot.records.push(...page.records);
    snapshot.left ??= page.left;
    snapshot.waits = page.waits ?? [];
    if (!page.more) return snapshot;
  }
}

export async function remoteTests(pc: string, from: number, send: Send) {
  if (!pc) throw new Error("없는 PC");
  let snapshot = recent.get(pc);
  if (!from || !snapshot) {
    try {
      snapshot = await fetchTests(pc, send);
      recent.set(pc, snapshot);
    } catch {
      snapshot = { ...snapshot, records: snapshot?.records ?? [], waits: [] };
    }
  }
  return { ...snapshot, records: snapshot.records.slice(from, from + 2000), more: snapshot.records.length > from + 2000 };
}

type Selection = { pc: string; count: number; revision?: string };
type Failure = { pc: string; reason: string };

// Each PC checks the revision and deletion permission itself. Never queue a retry.
export async function clearSelection(body: Record<string, unknown>, send: Send) {
  const { card, result } = body;
  const parts = body.parts as Selection[];
  if (typeof card !== "string" || typeof result !== "string" || !["", "ok", "failed", "skipped", "stopped"].includes(result) ||
      !Array.isArray(parts) || !parts.length || parts.some((p) => !p || typeof p.pc !== "string" || !Number.isSafeInteger(p.count) || p.count < 1) ||
      new Set(parts.map((p) => p.pc)).size !== parts.length) throw new Error(invalid);
  const known = new Set((await read()).pcs?.list.map((p) => p.id));
  const outcomes = await Promise.all(parts.map(async ({ pc, count, revision }): Promise<Failure | null> => {
    const request = { card, result, count, revision };
    try {
      if (!pc) {
        await clearTests(request, false);
        return null;
      }
      if (!known.has(pc)) return { pc, reason: "연결 안 됨" };
      if (!revision) {
        // Old peers have no revision. Distinguish them from a lost connection.
        await send(pc, "view", "GET", "/api/drills?from=0&tests=1", undefined);
        return { pc, reason: "버전업 필요" };
      }
      const { status, body } = await send(pc, "delete", "DELETE", "/api/drills", request);
      const reply = body as { gone?: number; error?: string };
      if (status === 404 || status === 405) return { pc, reason: "버전업 필요" };
      if (status !== 200 || reply?.gone !== count) return { pc, reason: reply?.error || "기록 삭제 실패" };
      const cached = recent.get(pc);
      if (cached?.revision === revision) {
        cached.records = cached.records.filter((r) => (card && r.job !== card) || (result && r.result !== result));
      }
      return null;
    } catch (e) {
      const message = (e as Error).message;
      return { pc, reason: pc && /끊김|연결 안 됨|응답하지 않음/.test(message) ? "연결 안 됨" : message || "기록 삭제 실패" };
    }
  }));
  const deleted = parts.filter((_, i) => !outcomes[i]);
  const gone = deleted.reduce((sum, part) => sum + part.count, 0);
  if (gone) await update((d) => addAct(d, null, `테스트 기록 ${gone}개 삭제됨`, "did", undefined, { kind: "drill" })).catch(console.error);
  return { gone, failed: outcomes.filter((f) => f !== null) };
}
