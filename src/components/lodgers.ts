import { useContext, useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { Lodger } from "@/lib/lodgers";
import type { JobView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { StorePcs } from "./depots";
import { at } from "./me";

// Backup files that were sent to a store of another PC. Only that PC knows them, so each is asked once for all cards.
const AGAIN = 60_000; // ms
type Known = { at: number; all?: Map<string, Lodger[]> };
const known = new Map<string, Known>(), told = new Set<() => void>();
let turn = 0;
const listen = (one: () => void) => { told.add(one); return () => { told.delete(one); }; };

function look(pc: string, now: boolean) {
  const its = known.get(pc) ?? { at: 0 };
  if (!now && Date.now() - its.at < AGAIN) return;
  its.at = Date.now();
  known.set(pc, its);
  // One that cannot be asked keeps what it said last.
  ask<Lodger[]>(at(pc, "/api/disks/lodgers")).then((all) => { its.all = Map.groupBy(all, (one) => one.job); turn++; for (const one of told) one(); }, () => {});
}

// unknown: a PC did not say what lies there.
export function useLodgers(job: JobView, state: string, seen: boolean): { all: (Lodger & { pc: string })[]; unknown: boolean } {
  useSyncExternalStore(listen, () => turn);
  const virtual = job.id.startsWith(OURS), pcs = useContext(StorePcs).filter(({ id }) => id !== (job.pc ?? "") && id.startsWith(OURS) === virtual);
  const key = JSON.stringify(pcs.map(({ id, online }) => [id, online]));
  const read = useEffectEvent((now: boolean) => { for (const { id, online } of pcs) if (online) look(id, now); });
  useEffect(() => { if (seen) read(false); }, [key, state, seen]);
  useEffect(() => {
    const changed = (e: Event) => { if ((e as CustomEvent).detail === job.id) read(true); };
    window.addEventListener("copies-changed", changed);
    return () => window.removeEventListener("copies-changed", changed);
  }, [job.id]);
  return { all: pcs.flatMap(({ id, name }) => (known.get(id)?.all?.get(job.id) ?? []).map((one) => ({ ...one, pc: name }))), unknown: pcs.some(({ id }) => !known.get(id)?.all) };
}
