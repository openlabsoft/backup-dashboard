import { useEffect, useMemo, useState } from "react";
import { language } from "@/i18n";
import type { TabCount } from "@/lib/tab-counts";
import type { DepotView, JobView, PcView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { pollAfter } from "./poll";
import type { View } from "./Pcs";

// How many there are in some of the tabs, whether they are open or not: the same as they tell inside, of the PCs that are chosen. One that is not known is missing.
const AGAIN = 30_000, SOON = 3000, SETTLES = 500; // ms until it is asked again: usually, while something is still being looked at, and after something changed
type Counts = Partial<Record<View, number>>;
type Told = Record<string, TabCount>;
type Answer = { real: Told; virtual?: Told };

// done: another number when something came of the virtual cards.
export function useTabCounts({ pcs, shown, jobs, depots, done }: { pcs: PcView[]; shown: PcView[]; jobs: JobView[] | null; depots: Record<string, DepotView[]>; done: number }): Counts {
  const [told, setTold] = useState<Answer>();
  // What has to be different for another number of files or disks.
  const key = useMemo(() => JSON.stringify([done, pcs.map(({ id, online }) => [id, online]), jobs?.map((job) => [job.id, job.log[0]?.at, job.count, job.counts, job.draft, job.dest, job.stores?.length, job.copying?.ended?.at])]), [done, pcs, jobs]);
  const ready = !!jobs;
  useEffect(() => {
    if (!ready) return;
    let stop = () => {}, left = false;
    const look = async () => {
      const next = await ask<Answer>("/api/files/counts").catch(() => null);
      if (left) return;
      // The disks of a PC that is away stand in their tab as they were.
      if (next) setTold((had) => ({ ...next, real: { ...Object.fromEntries(Object.entries(had?.real ?? {}).map(([pc, { disks }]) => [pc, { disks }])), ...next.real } }));
      stop = pollAfter(() => void look(), next && Object.values(next.real).some(({ soon }) => soon) ? SOON : AGAIN);
    };
    stop = pollAfter(() => void look(), SETTLES);
    return () => { left = true; stop(); };
  }, [ready, key]);
  return useMemo(() => {
    if (!jobs) return {};
    const cards = Map.groupBy(jobs, (job) => job.pc ?? ""), virtual = (id: string) => id.startsWith(OURS);
    const sum = (list: PcView[], of: (pc: PcView) => number | undefined) => list.reduce<number | undefined>((all, pc) => { const n = all === undefined ? undefined : of(pc); return n === undefined ? undefined : all! + n; }, 0);
    const online = shown.filter((pc) => pc.online);
    return {
      all: sum(shown, ({ id, count }) => (virtual(id) ? count ?? 0 : cards.get(id)?.length ?? 0)),
      files: told && sum(online, ({ id }) => { const n = (virtual(id) ? told.virtual : told.real)?.[id]?.files; return n === undefined ? undefined : n + (id ? 0 : told.virtual?.[""]?.files ?? 0); }),
      stores: sum(shown, ({ id, online }) => depots[id]?.length ?? (online ? undefined : 0)),
      connections: pcs.length,
      disks: told && sum(shown, ({ id, online }) => (virtual(id) ? told.virtual : told.real)?.[id]?.disks ?? (online ? undefined : 0)),
    };
  }, [pcs, shown, jobs, depots, told]);
}

const plain = new Intl.NumberFormat(language), few = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
export const fewer = (n: number) => (n < 10_000 ? plain : few).format(n);
export const exact = (n: number) => plain.format(n);
