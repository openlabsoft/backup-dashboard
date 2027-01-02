import { useCallback, useSyncExternalStore } from "react";
import { language, tr } from "@/i18n";
import { upgrade } from "@/lib/keep";
import type { Listed } from "@/lib/retention";
import { ask } from "./ask";
import { lookAtTask, startTask } from "./cleanup-sums";
import { at } from "./me";
import { drawDeletion, forgetDeletion } from "./transfers";

// Deleting many backup files of one disk. It goes on when its bubble is closed: how far it is stands at the top of the page, see TransferToast.tsx, and in the bubble when that is opened again.
const POLL = 700; // ms between looks at how far it is
const VIRTUAL = "virtual-"; // of developer mode: see lib/virtual-id.ts
const n = (many: number) => many.toLocaleString(language);

// spot: what it is known by here: the disk, or one card at one of its places there.
type Order = { pc: string; pcName: string; spot: string; title: string; by: "days" | "count" | "all" | "picked"; value: string; files: number; size: number | null; note: string[]; body: ({ listed: Listed[]; token: string } | { files: { id: string; place: string; name: string }[] }) & Record<string, unknown>; onDone: () => void };
export type Cleanup = Pick<Order, "pc" | "spot" | "by" | "value" | "files" | "size"> & { gone: number; over: boolean; said: string; problem: string };
type Task = Awaited<ReturnType<typeof startTask>>;
type Going = { order: Order; view: Cleanup; task?: Task; stopped: boolean };

const all = new Map<string, Going>();
const open = new Map<string, number>(); // how many bubbles of a disk are open: the result stays there for one that is
const listeners = new Set<() => void>();
const tell = () => { for (const one of listeners) one(); };
const keyOf = (pc: string, spot: string) => JSON.stringify([pc, spot]);

export function useCleanup(pc: string, spot: string): Cleanup | undefined {
  const key = keyOf(pc, spot);
  return useSyncExternalStore(useCallback((told: () => void) => {
    listeners.add(told);
    open.set(key, (open.get(key) ?? 0) + 1);
    return () => {
      listeners.delete(told);
      open.set(key, open.get(key)! - 1);
      if (!open.get(key) && all.get(key)?.view.over) all.delete(key);
    };
  }, [key]), () => all.get(key)?.view);
}
export function forgetCleanup(pc: string, spot: string) {
  const key = keyOf(pc, spot);
  if (all.get(key)?.view.over && all.delete(key)) tell();
}

// What was deleted until then stays deleted. The one that is under way is still finished.
export async function stopCleanup(pc: string, spot: string) {
  const going = all.get(keyOf(pc, spot));
  if (!going || going.view.over) return;
  if (going.task && !going.task.stops) throw new Error(upgrade);
  going.stopped = true; // without a task yet: as soon as there is one
  if (going.task) await ask(at(pc, `/api/disks/task/${going.task.id}/stop`), "POST").catch((e) => { going.stopped = false; throw e; });
}

// begun: it was let go by an administrator already.
export function startCleanup(order: Order, begun?: Task) {
  const { pc, spot, by, value, files, size } = order, key = keyOf(pc, spot);
  if (all.get(key)?.view.over === false) return;
  const going: Going = { order, stopped: false, view: { pc, spot, by, value, files, size, gone: 0, over: false, said: "", problem: "" } };
  all.set(key, going);
  void run(key, going, begun);
}

async function run(key: string, going: Going, begun?: Task) {
  const { order } = going, { pc, spot, files, body } = order, why = new Set<string>();
  let gone = 0, failed = 0, sent = false;
  const show = (more: Partial<Cleanup> = {}, ended?: { good: boolean; text: string }) => {
    going.view = { ...going.view, gone, said: `${n(gone)}개 삭제됨`, ...more };
    drawDeletion(spot, order, { nth: gone, of: files, share: files ? gone / files : 0, ...(ended && { ended: { ...ended, at: new Date().toISOString() } }) }, failed > 0);
    tell();
  };
  show();
  try {
    let task = going.task = begun ?? await startTask(pc, { ...body, free: true, confirmed: true });
    for (;;) {
      ({ gone, failed } = task);
      for (const one of task.why) why.add(one);
      show();
      if (task.over) break;
      if (going.stopped && !sent) { sent = true; await stopCleanup(pc, spot).catch(() => {}); }
      await new Promise((resolve) => setTimeout(resolve, POLL));
      task = going.task = await lookAtTask(pc, task);
    }
  } catch (e) {
    const { message } = e as Error;
    // Its virtual PC was taken away meanwhile.
    if (pc.startsWith(VIRTUAL) && ["없는 PC", "없는 작업"].includes(message)) { all.delete(key); forgetDeletion(spot, pc); return tell(); }
    failed = files - gone;
    why.add(message);
  }
  const cancelled = !!going.task?.stopped, reasons = [...why].map(tr).join(", ");
  const said = [cancelled ? tr("취소됨") : "", tr(cancelled ? `${n(gone)}개 삭제됨` : `${n(gone)}개 삭제 완료`), failed ? tr(`${n(failed)}개 실패`) : ""].filter(Boolean);
  const text = said.join(", ") + (reasons && ` (${reasons})`);
  show({ over: true, said: said.join("\u2002"), problem: [...why, ...order.note].map(tr).join(", ") }, { good: !failed && !cancelled, text });
  if (!open.get(key)) all.delete(key);
  order.onDone();
}
