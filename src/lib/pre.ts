import { ASIDE, FIRST_PLACE, placesOf } from "./places";
import type { Job } from "./types";

// The backup of what is there just before a restore. It has a name of its own and lies beside the ordinary ones, but is none of them: it is not counted, never goes by itself, and nothing that asks for the newest backup gets it. Pure: also for the page.
export const PRE = ".pre-restore"; // at the end of the first part of the name
export const PRE_NAME = "복원 전 백업";
export const isPre = (name?: string | false | null) => !!name && /\.pre-restore-\d{8}-\d{6}(\.zip(\.age)?(\.\d{3})?)?$/.test(name);
// Those come after the others, each as they were.
export const preLast = <T extends { name: string }>(files: T[]) => [...files.filter((f) => !isPre(f.name)), ...files.filter((f) => isPre(f.name))];
// The card as such a backup sees it: when a place was chosen for it, only that one is on. It is made in the folder that was chosen for that.
export function preJob<T extends Pick<Job, "dest" | "drive" | "depot" | "more" | "placeId" | "placeOff" | "preTo" | "preTemp" | "tempDir">>(its: T): T {
  const to = its.preTo?.place, job = its.preTemp ? { ...its, tempDir: its.preTemp } : its;
  if (!to || !placesOf(job).some((p) => p.id === to)) return job;
  const off = (id: string) => (id === to ? undefined : true as const);
  return { ...job, placeOff: off(job.placeId ?? FIRST_PLACE), more: job.more?.map((p) => ({ ...p, aside: undefined, placeOff: off(p.id) })) };
}
// Version 1260 did not mark such a place yet.
export function markAside(job: Pick<Job, "more" | "called">) {
  for (const place of job.more ?? []) if (place.placeOff && job.called?.[place.id] === ASIDE) place.aside = true;
}
