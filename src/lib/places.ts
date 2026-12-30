import type { Drive, Job } from "./types";

// A backup can go to several places. The first one is in the job itself, the others are in `more`. Nothing here may need Node.
export const FIRST_PLACE = "first";
export type Place = { id: string; dest: string; drive?: Drive };
type Placed = Pick<Job, "dest" | "drive" | "more"> & Partial<Pick<Job, "called">>;

export const placesOf = ({ dest, drive, more }: Placed): Place[] => [{ id: FIRST_PLACE, dest, drive }, ...(more ?? [])];
// What a place is called: the name it was given, or its number.
export function titleOf(job: Placed, id: string) {
  const places = placesOf(job), i = places.findIndex((p) => p.id === id);
  return job.called?.[id] || (places.length > 1 ? `저장 위치 ${i + 1}` : "최종 저장 위치");
}
export const isMany = (job: { more?: unknown[] }) => !!job.more?.length;
// The backup as if it went only to this place.
export const only = <T extends Placed>(job: T, { dest, drive }: Omit<Place, "id">): T => ({ ...job, dest, drive, more: undefined });
export const spread = <T extends Placed>(job: T): T[] => placesOf(job).map((place) => only(job, place));
// As if it went only to the one with this id; without one, or with one that is gone, to the first.
export const placed = <T extends Placed>(job: T, id?: unknown): T => only(job, placesOf(job).find((p) => p.id === id) ?? job);
// All of them as they are saved, to change something in them.
export const drivesOf = (jobs: Placed[]) => jobs.flatMap((job) => placesOf(job).flatMap(({ drive }) => drive ?? []));
