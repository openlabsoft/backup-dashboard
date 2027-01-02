import type { DrillRecord } from "./types";

export type TestPage = { records: DrillRecord[]; waits: string[]; left?: { job: string; bytes: number }[]; revision?: string; more?: boolean; next?: string; again?: boolean };

export const drillUrl = (from: number, after?: string) => `/api/drills?from=${from}${after ? "&after=" + encodeURIComponent(after) : ""}`;

// Use a stable id where available, and offsets for old PCs. Never combine
// different revisions into a single deletion selection.
export async function loadTests(page: (from: number, after?: string) => Promise<TestPage>, left = () => false) {
  const records = new Map<string, DrillRecord>();
  let first: TestPage | undefined, after: string | undefined, from = 0, retried = false;
  for (;;) {
    let next: TestPage;
    try { next = await page(from, after); }
    catch (e) {
      if (retried || left()) throw e;
      retried = true;
      continue;
    }
    if (first && (next.again || first.revision !== next.revision) && !left()) {
      if (retried) throw new Error("삭제 대상 확인 불가");
      after = undefined;
      retried = true;
      records.clear();
      first = undefined;
      from = 0;
      continue;
    }
    first ??= next;
    const before = records.size;
    for (const record of next.records) records.set(record.id, record);
    if (!next.more || left() || before === records.size) return { ...first, records: [...records.values()], more: false };
    after = next.next;
    from += next.records.length;
  }
}

export function deletionPrompt(allowed: boolean, loaded: boolean, count: number) {
  if (!allowed) return "삭제 권한 없음";
  if (!loaded) return "wait";
  return count ? "confirm" : "테스트 기록 없음";
}

// The time stored on a test is its start. An overlapping test can finish after confirmation.
export const finishedAt = (r: Pick<DrillRecord, "at" | "durationMs">) => Date.parse(r.at) + (r.durationMs || 0);

export function testSelection(records: (DrillRecord & { pc: string })[]) {
  return [...Map.groupBy(records, (r) => r.pc)].map(([pc, items]) => ({
    pc, count: items.length, until: items.reduce((last, r) => Math.max(last, finishedAt(r)), 0),
  }));
}
