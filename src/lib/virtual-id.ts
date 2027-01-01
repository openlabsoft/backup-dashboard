import type { DepotView, JobView } from "./types";

// Developer mode: what everything has in front of its id that there is only virtually. The program makes these ids itself, and never for something real. For the page too.
export const OURS = "virtual-";
export const HERE = `${OURS}here`; // stands for a PC: the virtual cards that are on none, and what lies virtually in the copy stores of real PCs
export const ALL = `${OURS}all`; // stands for a PC too: all virtual ones that are shown, looked at together
export type Ends = "ok" | "failed" | "mixed"; // how their backups end

export function virtualUses(depot: DepotView, jobs: JobView[]): DepotView["uses"] {
  const { id, copy } = depot;
  return jobs.flatMap(job => {
    const link = copy ? job.stores?.find(s => s.depot?.id === id)?.depot ?? job.cloudStores?.find(s => s.link === id)?.tail
      : job.depot?.id === id ? job.depot : job.more?.find(p => p.depot?.id === id)?.depot;
    return link ? [{ job: job.id, name: job.name, type: job.type, copy: !!copy, at: link.sub }] : [];
  });
}
// The account of the clouds of a virtual PC.
export const mailOn = (pc: string) => `virtual${/\d+$/.exec(pc)?.[0] ?? ""}@example.com`; // of nobody
