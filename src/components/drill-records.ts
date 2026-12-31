import { pollAfter } from "./poll";
import { useEffect, useRef, useState } from "react";
import { loadTests, type TestPage } from "@/lib/test-selection";
import type { DrillRecord, JobView, PcView } from "@/lib/types";
import { restoreText } from "@/lib/words";
import { ask } from "./ask";
import { at } from "./me";
import { OURS } from "./pretend-state";

export type Rec = DrillRecord & { pc: string };
type Left = { job: string; bytes: number }; // what drills left behind on the disk
export type Source = { revision?: string };

// Every drill on the PCs that are shown, read anew when one begins or ends.
export function useRecords(list: PcView[], jobs: JobView[]) {
  const [all, setAll] = useState<{ key: string; sources: Map<string, Source>; records: Rec[]; waits: string[]; left: Left[] } | null>(null);
  const [asked, again] = useState(0);
  const key = `${asked} ${list.map((p) => `${p.id} ${p.online}`).join()} ${jobs.map((j) => `${j.id} ${j.drilled?.at ?? ""} ${!!j.drilling}`).join()}`;
  const now = useRef(list);
  useEffect(() => { now.current = list; });
  useEffect(() => {
    let left = false;
    void Promise.all(now.current.map(async ({ id }) => {
      try {
        const remote = id && !id.startsWith(OURS);
        const page = await loadTests((from) => ask<TestPage>(remote ? `/api/drills/remote?pc=${encodeURIComponent(id)}&from=${from}` : at(id, `/api/drills?from=${from}&tests=1`)), () => left);
        const records = page.records.map((r) => ({ ...r, message: restoreText(r.message), pc: id }));
        return { id, source: { revision: page.revision }, records, waits: page.waits, left: page.left ?? [] };
      } catch { return { id, source: {}, records: [], waits: [], left: [] }; }
    })).then((parts) => {
      if (!left) setAll({ key, sources: new Map(parts.map((p) => [p.id, p.source])), records: parts.flatMap((p) => p.records).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), waits: parts.flatMap((p) => p.waits), left: parts.flatMap((p) => p.left) });
    });
    return () => { left = true; };
  }, [key]);
  // A short one can be over before anything was told of it: looked at until nothing waits any more.
  const waiting = !!all?.waits.length;
  useEffect(() => {
    if (!waiting) return;
    const stop = pollAfter(() => again((i) => i + 1), 2000, true);
    return stop;
  }, [waiting]);
  const discard = (ids: Set<string>) => {
    setAll((old) => old && { ...old, key: "", records: old.records.filter((r) => !ids.has(JSON.stringify([r.pc, r.id]))) });
    again((i) => i + 1);
  };
  // A test can finish after the tab has already closed.
  const pending = useRef<Set<ReturnType<typeof setTimeout>> | null>(null);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    pending.current = timers;
    return () => {
      pending.current = null;
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, []);
  const refresh = () => {
    const timers = pending.current;
    if (!timers) return;
    again((i) => i + 1);
    const timer = setTimeout(() => {
      timers.delete(timer);
      again((i) => i + 1);
    }, 1500);
    timers.add(timer);
  };
  return { ...(all ?? { records: [] as Rec[], waits: [] as string[], left: [] as Left[], sources: new Map<string, Source>() }), loaded: !!all, current: all?.key === key, discard, again: refresh };
}
