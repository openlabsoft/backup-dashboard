import { drillUrl, finishedAt, loadTests } from "./test-selection";
import { clearTests, drillRows } from "./drill-log";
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
  return loadTests(async (from, after) => {
    const { status, body } = await send(pc, "view", "GET", drillUrl(from, after) + "&tests=1", undefined);
    const page = body as Snapshot & { more: boolean };
    if (status !== 200 || !Array.isArray(page?.records)) throw new Error("테스트 기록 없음");
    return page;
  });
}

// fresh: asked for again, instead of what was read last.
export async function testsOf(pc: string, send: Send, fresh: boolean): Promise<Snapshot> {
  if (!pc) throw new Error("없는 PC");
  let snapshot = recent.get(pc);
  if (fresh || !snapshot) {
    try {
      snapshot = await fetchTests(pc, send);
      recent.set(pc, snapshot);
    } catch {
      snapshot = { ...snapshot, records: snapshot?.records ?? [], waits: [] };
    }
  }
  return snapshot;
}

export async function remoteTests(pc: string, from: number, send: Send, after?: string) {
  const snapshot = await testsOf(pc, send, !from);
  return { ...snapshot, ...drillRows(snapshot.records, from, after) };
}

type Selection = { pc: string; count: number; until?: number; revision?: string };
type Outcome = { gone: number; active?: string; reason?: string };

// One immediate retry per PC. No work is retained for a later connection.
export async function clearSelection(body: Record<string, unknown>, send: Send) {
  const { card, result } = body;
  const parts = body.parts as Selection[];
  if (typeof card !== "string" || typeof result !== "string" || !["", "ok", "failed", "skipped", "stopped"].includes(result) ||
      !Array.isArray(parts) || !parts.length || parts.some((p) => !p || typeof p.pc !== "string") ||
      new Set(parts.map((p) => p.pc)).size !== parts.length) throw new Error(invalid);
  const known = new Set((await read()).pcs?.list.map((p) => p.id));
  const outcomes = await Promise.all(parts.map(async ({ pc, count, revision, until }): Promise<Outcome> => {
    const request = { card, result, count, revision, until };
    let reason = "기록 삭제 실패";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (!pc) return await clearTests(request, false);
        if (!known.has(pc)) return { gone: 0, reason: "연결 안 됨" };
        if (!revision) {
          await send(pc, "view", "GET", "/api/drills?from=0&tests=1", undefined);
          return { gone: 0, reason: "버전업 필요" };
        }
        const response = await send(pc, "delete", "DELETE", "/api/drills", request);
        const reply = response.body as { gone: number; active?: string; error?: string };
        if (response.status === 404 || response.status === 405) return { gone: 0, reason: "버전업 필요" };
        if (response.status === 403) return { gone: 0, reason: reply?.error || "삭제 권한 없음" };
        if (response.status !== 200 || !Number.isSafeInteger(reply?.gone) || reply.gone < 0) {
          reason = reply?.error === invalid ? "버전업 필요" : reply?.error || "기록 삭제 실패";
          continue;
        }
        const cached = recent.get(pc);
        if (cached && (until !== undefined || cached.revision === revision)) {
          cached.records = cached.records.filter((r) => r.id === reply.active || (card && r.job !== card) ||
            (result && r.result !== result) || (until !== undefined && finishedAt(r) > until));
        }
        return { gone: reply.gone, active: reply.active };
      } catch (e) {
        const message = (e as Error).message;
        reason = pc && /끊김|연결 안 됨|응답하지 않음/.test(message) ? "연결 안 됨" : message || "기록 삭제 실패";
      }
    }
    return { gone: 0, reason };
  }));
  const gone = outcomes.reduce((sum, one) => sum + one.gone, 0);
  if (gone) await update((d) => addAct(d, null, `테스트 기록 ${gone}개 삭제됨`, "did", undefined, { kind: "drill" })).catch(console.error);
  const failed = outcomes.flatMap(({ reason }, i) => reason ? [{ pc: parts[i].pc, reason }] : []);
  const active = outcomes.flatMap((one, i) => one.active ? [{ pc: parts[i].pc, id: one.active }] : []);
  return { gone, failed, active };
}
