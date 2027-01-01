import { FIXED } from "./fixed";
import type { Data } from "./store";
import type { JobView } from "./types";
import { OURS } from "./virtual-id";
import { run } from "./virtual/run";
import { isBusy, logOf, type World } from "./virtual/world";

export const virtualId = (id: unknown) => typeof id === "string" && id.startsWith(OURS);
export const virtualPcs = (world: World) => world.pcs.slice(0, FIXED.relayPcs);

export const virtualBusy = (world: World | undefined, card: string) => !!world?.run(() => { const job = world.jobs.get(card); return job && isBusy(job); });

// An empty PC id is the virtual part of the dashboard PC.
export function virtualPart(world: World, pc: string) {
  const jobs: JobView[] = [];
  for (const id of world.jobs.ids(pc)) {
    jobs.push(world.jobs.get(id)!);
    if (jobs.length === FIXED.relayCards) break;
  }
  return { world, pc, jobs };
}
export type VirtualPart = ReturnType<typeof virtualPart>;

export function startVirtual(world: World | undefined, d: Data, pc: unknown, card: string) {
  if (!world || !d.dev || !d.notify?.phone?.show || !virtualId(card)) return;
  const id = pc === undefined || pc === d.relay?.pc ? "" : virtualPcs(world).find(p => p.id === pc && p.online)?.id;
  if (id === undefined) return;
  const jobs = world.jobs;
  return world.run(() => {
    const job = virtualPart(world, id).jobs.find(j => j.id === card);
    if (!job || job.draft || isBusy(job)) return;
    const before = logOf(card)?.timeAt(0);
    run(card, false);
    return () => world.run(() => {
      if (jobs !== world.jobs) return "failed";
      const current = jobs.get(card);
      if (current && isBusy(current)) return "running";
      const log = current && logOf(card);
      return log?.length && log.timeAt(0) !== before && log.at(0).ok ? "ok" : "failed";
    });
  });
}
