import type { Copying, JobView } from "@/lib/types";
import type { Preview } from "@/lib/retention";
import { tr } from "@/i18n";

export const activeTransfer = (one?: Copying | null) => one?.transfer && !one.ended ? one : undefined;

type Part = { pc: { id: string }; preview?: Preview };
// Only the jobs with files in this confirmation. A PC can have other transfers running.
export function interrupted(parts: Part[], jobs: JobView[]) {
  return parts.flatMap(({ pc, preview }) => {
    const ids = new Set(preview?.cards.filter(card => card.remove.length).map(card => card.id));
    return jobs.flatMap(job => {
      const one = activeTransfer(job.copying);
      return one && (job.pc ?? "") === pc.id && ids.has(job.id) ? [{ pc: pc.id, id: job.id, one }] : [];
    });
  });
}

export function stops(parts: ReturnType<typeof interrupted>, pc: string) {
  return parts.filter(p => p.pc === pc).map(({ id, one }) => ({ id, transfer: one.transfer }));
}

export function deleting(orders: Copying[]) {
  if (!orders.length) return;
  const move = orders.some(o => o.kind === "move"), copy = orders.some(o => o.kind === "copy");
  const label = move && copy ? tr("복사와 이동 취소하고 삭제") : move ? tr("이동 취소하고 삭제") : tr("복사 취소하고 삭제");
  const progress = orders.map(o => [tr(o.kind === "move" ? "이동 중" : "복사 중"), o.nth + "/" + o.of].join(" ")).join(", ");
  return { label, progress };
}
