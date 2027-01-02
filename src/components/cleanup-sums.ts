import type { TaskSums, TaskView } from "@/lib/disks";
import { type Preview, type PreviewSums, previewSums } from "@/lib/retention-sums";
import { isWrong } from "@/lib/keep";
import { ask } from "./ask";
import { at } from "./me";
import { bytes } from "./format";
import { tr } from "@/i18n";

// Whether that PC spares the newest one when it goes by the age.
export const spares = (said?: Said) => !!said && "sums" in said && said.sums.spared !== undefined;
export const SPARED = "기간이 지나도 마지막 1개는 지우지 않음";
// known: of the files of which it is known, when size is null because of others.
export type Room = { size: number | null; known?: number };
export const roomText = ({ size, known }: Room) => (size !== null ? bytes(size) : known ? tr("{0} 이상").replace("{0}", bytes(known)) : tr("확인 중"));

// How many files go and how far that is, without the name of each. A PC with an older version tells all names: then they are counted here.
export type Said = PreviewSums | Preview;
export const sumsOf = (said: Said, synced: (id: string) => boolean) => ("sums" in said ? said : previewSums(said, synced)).sums;

const taskOf = (task: TaskView | TaskSums): TaskSums => {
  if (!("rows" in task)) return task;
  const { rows, ...its } = task, failed = rows.filter((r) => r.state === "failed");
  return { ...its, of: rows.length, gone: rows.filter((r) => r.state === "gone").length, failed: failed.length, bytes: 0, why: [...new Set(failed.flatMap((r) => r.why ?? []))] };
};
// Who lets all files go: only sent with that one request, and kept nowhere.
export type Admin = { name: string; password: string };
// Starts it on several PCs. With an administrator one after the other: when the first says that it is the wrong one, nobody is asked any more, and nothing was deleted.
export function starter(admin?: Admin) {
  let before: Promise<unknown> = Promise.resolve(), wrong = "";
  return {
    wrong: () => wrong,
    start: (pc: string, body: Record<string, unknown>): ReturnType<typeof startTask> => {
      if (!admin) return startTask(pc, body);
      const mine = before.then(() => { if (wrong) throw new Error(wrong); return startTask(pc, { ...body, admin }); });
      before = mine.catch(({ message }: Error) => { if (isWrong(message)) wrong = message; });
      return mine;
    },
  };
}
// old: the PC tells all names. files: only these, which were chosen one by one.
export async function startTask(pc: string, body: Record<string, unknown>) {
  const task = await ask<TaskView | TaskSums>(at(pc, "files" in body ? "/api/disks/drop" : "/api/disks/retention/apply"), "POST", { ...body, sums: true });
  return { ...taskOf(task), old: "rows" in task };
}
export const lookAtTask = async (pc: string, { id, old }: { id: string; old: boolean }) => ({ ...taskOf(await ask<TaskView | TaskSums>(at(pc, `/api/disks/task/${id}${old ? "" : "/sums"}`))), old });
