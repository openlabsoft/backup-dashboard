import type { FreeAct, FreeCheck, FreeTask, FreeWish } from "@/lib/explore-types";
import { TransferResult } from "@/lib/transfer-result";
import { tr } from "@/i18n";
import { ask } from "../ask";
import { drawDeletion, drawMany } from "../transfers";
import { COPIED, DELETED, during, nameIn, parentOf, shut, trace } from "./steps";

// Files and folders outside of the stores, while the check at the top is on. Every request says so: without it the program refuses, see server/explore-free.controller.ts.
export const askFree = <T>(pc: string, what: "check" | "begin" | `put/${"check" | "begin" | "part" | "end"}`, body: object) => ask<T>(`/api/explore/free/${what}`, "POST", { ...body, edit: true }, pc);
export const checkFree = (pc: string, paths: string[], to?: string) => askFree<FreeCheck>(pc, "check", { paths, ...(to !== undefined && { to }) });

let turns = 0;
// title: where it goes, or what is deleted. gives: how many of the chosen files take the place of another one, which are told apart from the others. plain: this is the undoing itself.
export const goFree = (pc: string, wish: FreeWish, { title, pcName, gives = 0, plain }: { title: string; pcName: string; gives?: number; plain?: boolean }, changed: () => void) => during(async () => {
  const id = `free ${++turns}`, { act, paths: { length: of } } = wish;
  const keep = act === "move" && !plain ? await trace({ pc, title: nameIn(parentOf(wish.paths[0])), free: wish.paths, to: wish.to }) : undefined;
  let task: FreeTask | undefined;
  const stop = async () => { if (task) await ask("/api/explore/free/stop", "POST", { id: task.id }, pc); };
  const draw = (ended?: { good: boolean; text: string }) => {
    const its = { nth: Math.min(of, (task ? task.done + task.failed + task.skipped : 0) + 1), of, share: ended ? 1 : task?.share ?? 0, ...(ended && { ended: { ...ended, at: new Date().toISOString() } }) };
    if (act === "delete") drawDeletion(id, { pc, pcName, title, stop }, its, !!ended && !ended.good); else drawMany(id, { kind: act, to: title, waiting: false, ...its }, stop);
  };
  draw();
  try {
    task = await askFree<FreeTask>(pc, "begin", wish);
    for (let wait = 60; !task.ended; wait = Math.min(400, wait * 2)) {
      await new Promise((ok) => setTimeout(ok, wait));
      task = await ask<FreeTask>("/api/explore/free/task", "POST", { id: task.id }, pc);
      if (!task.ended) draw();
    }
    draw({ good: !task.failed && !task.stopped, text: task.stopped && act !== "delete" ? "취소됨" : said(act, task, gives) });
  } catch (e) { draw({ good: false, text: (e as Error).message }); }
  if (keep) await keep(); else if (!plain && task?.done) shut(act === "delete" ? DELETED : COPIED);
  changed();
});
function said(act: FreeAct, { done, skipped, replaced, failed, whys, stopped }: FreeTask, gives: number) {
  if (act === "delete") return [stopped ? tr("취소됨") : "", tr(stopped || failed ? `${done}개 삭제됨` : `${done}개 삭제 완료`), failed ? tr(`${failed}개 실패`) : ""].filter(Boolean).join(", ") + (whys.length ? ` (${whys.map(tr).join(", ")})` : "");
  const result = new TransferResult();
  for (const why of whys) result.fail(why);
  Object.assign(result, { done: done - Math.min(gives, replaced), present: skipped, replaced, failed } satisfies Partial<TransferResult>);
  return result.text(act === "move");
}
