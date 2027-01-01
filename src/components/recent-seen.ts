import { useEffect, useRef, useState } from "react";
import type { BackupsSeen } from "@/lib/backups-seen";
import type { JobView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { pollAfter } from "./poll";

const URL = "/api/files/recent", VIRTUAL = "virtual";
type Last = { at: string; end: number };

// The latest backup this member has not seen yet, and what to do once the recent ones were looked at.
// lately: of the virtual cards that are not among the jobs.
export function useUnseen(jobs: JobView[], lately: Last | undefined) {
  const [seen, setSeen] = useState<BackupsSeen>(), turn = useRef(0);
  // By the PC the one that ended last: the clocks of two PCs are never compared.
  const last = new Map<string, Last>();
  const add = (key: string, one: Last) => { if (one.end > (last.get(key)?.end ?? 0)) last.set(key, one); };
  if (lately) add(VIRTUAL, lately);
  for (const job of jobs) {
    const entry = job.log.find((e) => !e.cancelled);
    if (entry) add(job.id.startsWith(OURS) ? VIRTUAL : job.pc ?? "", { at: entry.at, end: Date.parse(entry.at) + Math.max(0, entry.durationMs) });
  }
  const key = [...last].map(([pc, { end }]) => `${pc} ${end}`).sort().join();
  useEffect(() => {
    let left = false;
    const read = () => {
      const mine = ++turn.current;
      void ask<BackupsSeen>(URL).then((its) => { if (!left && mine === turn.current) setSeen(its); }, () => {});
    };
    const first = pollAfter(read, 0), stop = pollAfter(read, 30000, true); // another browser of the same member
    return () => { left = true; first(); stop(); };
  }, [key]);
  const fresh = seen ? [...last].flatMap(([pc, one]) => (one.end > (pc === VIRTUAL ? seen.virtual : seen.real[pc] ?? 0) ? [one.at] : [])) : [];
  function see() {
    turn.current++;
    const now: BackupsSeen = { real: { ...seen?.real }, virtual: last.get(VIRTUAL)?.end ?? 0 };
    for (const [pc, { end }] of last) if (pc !== VIRTUAL) now.real[pc] = end;
    setSeen(now);
    void ask(URL, "POST", now).catch(() => {});
  }
  return { latest: fresh.reduce<string | undefined>((best, at) => (!best || at > best ? at : best), undefined), see };
}
