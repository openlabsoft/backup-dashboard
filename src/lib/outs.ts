import fs from "node:fs/promises";
import path from "node:path";
import { key } from "./depot-place";
import { refuseLocked } from "./file-marks";
import { type Data, read, update } from "./store";
import { markAt } from "./swap";

// Backup files that were put into a folder outside of the stores. Which file that is, is known by its mark and not by its name: only the very one that the dashboard put there can go back into a store as a backup.
export type Out = { at: string; job: string; name: string; made: string; mark: string };
export const OUT = "out "; // before its path, where the place of a file is asked for
const KEPT = 5000;

export async function keepOut(one: Omit<Out, "mark">) {
  const mark = await markAt(one.at);
  if (mark) await update((d) => { d.outs = [...(d.outs ?? []).filter((its) => key(its.at) !== key(one.at)), { ...one, mark }].slice(-KEPT); });
}
export const isOut = async (one: Out, name = one.name) => one.name === name && await markAt(one.at).catch(() => "") === one.mark;
export async function outAt(job: string, from: string, name: string): Promise<Out> {
  const at = from.slice(OUT.length), one = (await read()).outs?.find((its) => its.job === job && key(its.at) === key(at));
  if (!one || !await isOut(one, name)) throw new Error("백업 기록으로 확인할 수 없는 파일");
  return one;
}
// Once it has arrived in a store.
export async function dropOut(job: string, from: string, name: string) {
  const one = await outAt(job, from, name);
  await refuseLocked({ job, place: from, name });
  await fs.rm(one.at, { recursive: true, force: true, maxRetries: 3 });
  await update((d) => { d.outs = d.outs?.filter((its) => key(its.at) !== key(one.at)); });
}
// A folder or file outside got another path on its disk: those in it are still the same ones.
export async function followOuts(from: string, to: string) {
  const mine = ({ at }: Out) => key(at).startsWith(key(from));
  if ((await read()).outs?.some(mine)) await update((d: Data) => { for (const one of d.outs ?? []) if (mine(one)) {
    const was = OUT + one.at;
    one.at = path.join(to, path.relative(from, one.at));
    for (const mark of d.marks ?? []) if (mark.place === was) mark.place = OUT + one.at;
  } });
}
