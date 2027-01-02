import fs from "node:fs/promises";
import path from "node:path";
import { always } from "./cancel";
import { dropKept } from "./drill-dock";
import type { DrillKept } from "./drill-kinds";
import { log } from "./log";
import { type Data, read, shared, update } from "./store";

// What restore tests left because somebody wanted it: of each card only what the last one left. Nothing takes it away by itself but the next one that leaves something, and the end of its card.
const PREFIX = "restore-kept-"; // never what tidying up looks for, see restsOf in drill.ts
export const keptAt = (home: string, job: string) => path.join(home, `${PREFIX}${job}`);
export const keptOf = (d: Pick<Data, "keptDrills">, job: string): DrillKept[] => (d.keptDrills ?? []).filter((one) => one.job === job).map((one) => ({ ...one, job: undefined }));

// What was unpacked gets a folder of its own beside that of the tests. On Windows something may still look into it for a moment.
export async function keepFolder(from: string, to: string) {
  await fs.rm(to, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  for (let n = 0; ; n++) {
    try { return await fs.rename(from, to); } catch (e) {
      if (n === 10 || !/^(EPERM|EBUSY|EACCES)$/.test((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await new Promise((done) => setTimeout(done, 300));
    }
  }
}
export const noteKept = (job: string, one: DrillKept) => update((d) => { d.keptDrills = [...(d.keptDrills ?? []).filter((its) => !one.dir || its.dir !== one.dir), { ...one, job }]; });

async function drop({ job, ...one }: DrillKept & { job: string }) {
  if (one.box) await dropKept(one.pc ?? "", one.box.name);
  else if (one.dir && path.isAbsolute(one.dir) && path.basename(one.dir) === `${PREFIX}${job}`) await fs.rm(one.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => { throw new Error("지우지 못한 파일이 있음"); });
  await update((d) => { d.keptDrills = d.keptDrills?.filter((its) => its.id !== one.id); });
  log(`restore drill: deleted what was kept in ${one.box?.name ?? one.dir}`);
}
// id: only that one. All the others of the card go as well when none is named. What cannot be reached now stays on the list.
export const dropDrill = (job: string, id?: string) => always(async () => {
  let problem: Error | undefined;
  for (const one of (await read()).keptDrills ?? []) if (one.job === job && (!id || one.id === id)) await drop(one).catch((e: Error) => { problem = e; });
  shared.changed?.();
  if (problem) throw problem;
});
// Of cards that are gone, also from the trash.
export async function tidyKept() {
  const { jobs, trash, keptDrills } = await read(), known = new Set([...jobs, ...(trash ?? []).map((t) => t.job)].map(({ id }) => id));
  for (const job of new Set((keptDrills ?? []).map((one) => one.job))) if (!known.has(job)) await dropDrill(job).catch((e) => console.error("kept restore test not deleted", e));
}
