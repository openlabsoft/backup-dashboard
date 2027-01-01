import { placesOf } from "./places";
import type { Job, RunState } from "./types";

// The settings can be saved at any time. A backup that runs keeps those it began with, see `ran` in types.ts, and what is known of the last one is only put right when it has ended.
type Known = { jobs: Job[]; state: Record<string, RunState> };

// What was known of the last backup, once the settings are others.
export function afresh(d: Known, id: string, old: Job, job: Job) {
  const state = d.state[id];
  if (!state) return;
  // Changing just the end folder keeps the same backup history and place ids.
  const sameStore = (a: Pick<Job, "depot">, b: Pick<Job, "depot">) => a.depot?.id && a.depot.id === b.depot?.id && a.depot.sub !== b.depot.sub;
  // A different source or place starts over: nothing has been backed up there yet.
  const promoted = job.placeId !== old.placeId && placesOf(old).find((p) => p.id === job.placeId);
  if (job.source !== old.source || (!promoted && !sameStore(old, job) && (job.dest !== old.dest || job.drive?.folder !== old.drive?.folder)) || job.host !== old.host || job.container !== old.container) {
    const { status, phase, message, startedAt } = state;
    if (status === "running") d.state[id] = { status, phase, message, startedAt }; // it waits for its turn, and will be the first one of these settings
    else delete d.state[id];
    return;
  }
  // Other files or another original: all places get the next one. What was known of a place goes with it.
  if (job.method !== old.method || JSON.stringify([job.skip, job.also, job.extras]) !== JSON.stringify([old.skip, old.also, old.extras])) delete state.round;
  const where = (j: Job) => new Map(placesOf(j).map((p) => [p.id, p.drive?.folder ?? p.dest]));
  const now = where(job), before = where(old);
  const gone = (at: string) => {
    if (now.get(at) === before.get(at)) return false;
    const a = placesOf(old).find((p) => p.id === at), b = placesOf(job).find((p) => p.id === at);
    return !a || !b || !sameStore(a, b);
  };
  for (const at of Object.keys(state.saved ?? {})) if (gone(at)) delete state.saved![at];
  if (promoted) {
    const saved = state.saved?.[promoted.id];
    state.count = saved?.count;
    state.same = saved?.same;
  }
  const active = placesOf(job).filter((p) => !p.placeOff);
  if (placesOf(old).some((p) => !active.some((a) => a.id === p.id) && !p.placeOff)) {
    if (state.status === "failed" && state.step?.startsWith("to") && active.every((p) => state.saved?.[p.id]?.ok)) {
      state.status = "ok";
      state.message = state.saved![active[0].id].message;
      delete state.noSpace;
      delete state.step;
    }
    delete state.round;
  }
  if (state.round) state.round.done = state.round.done.filter((at) => !gone(at));
}

// The backup has ended: from now on the settings count that were saved meanwhile.
export function settle(d: Known, id: string) {
  const state = d.state[id], ran = state?.ran, job = d.jobs.find((j) => j.id === id);
  if (!ran) return;
  delete state.ran;
  if (job) afresh(d, id, ran, job);
}
