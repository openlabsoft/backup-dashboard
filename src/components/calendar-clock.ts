import { useEffect, useState } from "react";
import type { JobView } from "@/lib/types";

// A calendar changes at local midnight. Queued and overdue entries also display the current minute.
export function useCalendar(jobs?: JobView[], recent?: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const plan = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      let next = new Date(now).setHours(24, 0, 0, 0);
      for (const job of jobs ?? []) {
        if (recent !== undefined) {
          const expires = job.lastSuccess && Date.parse(job.lastSuccess) + recent;
          if (expires && expires > now) next = Math.min(next, expires);
        } else if (!job.draft) {
          const first = job.enabled && job.next ? Date.parse(job.next) : Infinity;
          if (job.status === "queued" || first <= now) next = Math.min(next, now - now % 60000 + 60000);
          else if (first > now) next = Math.min(next, first);
        }
      }
      timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()));
    };
    const resume = () => {
      clearTimeout(timer);
      if (!document.hidden) setNow(Date.now());
    };
    plan();
    document.addEventListener("visibilitychange", resume);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", resume); };
  }, [jobs, recent, now]);
  return now;
}
