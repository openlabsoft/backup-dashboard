import type { JobView } from "@/lib/types";

export type State = "running" | "queued" | "next";
export type Turn = { job: JobView; at: number; state: State };

// When a backup will be until then. How those before it ended is told in the line of what is done alone. The first time comes from the program, the ones after it from the settings.
export function turns(job: JobView, now: number, until: number): Turn[] {
  if (job.draft) return [];
  const all: Turn[] = [];
  const busy = job.status === "running" || job.status === "queued";
  if (busy) all.push({ job, at: now, state: job.status === "running" ? "running" : "queued" });
  if (!job.enabled || !job.next) return all;
  const first = Date.parse(job.next);
  if (!busy || first > now) all.push({ job, at: Math.max(first, now), state: "next" });
  const [hour, minute] = (job.time ?? "").split(":").map(Number);
  for (let n = 1; ; n++) {
    const day = new Date(first);
    day.setDate(day.getDate() + n);
    if (job.time) day.setHours(hour, minute, 0, 0);
    if (day.getTime() > until) return all;
    if (day.getTime() > now && (job.weekdays?.length ? job.weekdays.includes(day.getDay()) : n % Math.max(1, job.days) === 0)) all.push({ job, at: day.getTime(), state: "next" });
  }
}
