import type { TaskSums, TaskView } from "@/lib/disks";
import { type Preview, type PreviewSums, previewSums } from "@/lib/retention-sums";
import { ask } from "./ask";
import { at } from "./me";

// How many files go and how far that is, without the name of each. A PC with an older version tells all names: then they are counted here.
export type Said = PreviewSums | Preview;
export const sumsOf = (said: Said, synced: (id: string) => boolean) => ("sums" in said ? said : previewSums(said, synced)).sums;

const taskOf = (task: TaskView | TaskSums): TaskSums => {
  if (!("rows" in task)) return task;
  const { rows, ...its } = task, failed = rows.filter((r) => r.state === "failed");
  return { ...its, of: rows.length, gone: rows.filter((r) => r.state === "gone").length, failed: failed.length, bytes: 0, why: [...new Set(failed.flatMap((r) => r.why ?? []))] };
};
// old: the PC tells all names.
export async function startTask(pc: string, body: Record<string, unknown>) {
  const task = await ask<TaskView | TaskSums>(at(pc, "/api/disks/retention/apply"), "POST", { ...body, sums: true });
  return { ...taskOf(task), old: "rows" in task };
}
export const lookAtTask = async (pc: string, { id, old }: { id: string; old: boolean }) => ({ ...taskOf(await ask<TaskView | TaskSums>(at(pc, `/api/disks/task/${id}${old ? "" : "/sums"}`))), old });
