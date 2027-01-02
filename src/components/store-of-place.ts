import { ordinaryOf, placesOf } from "@/lib/places";
import { cloudName } from "@/lib/steps";
import type { JobView } from "@/lib/types";

type Its = Pick<JobView, "dest" | "drive" | "depot" | "more" | "placeId" | "placeOff" | "called">;
const plain = (job: Its, p: ReturnType<typeof placesOf>[number]) => job.called?.[p.id] || (p.drive ? cloudName(p.drive) : p.dest); // what a record calls it
// What a store of a backup is called where a file is chosen. nth: only when another one of the same backup is called the same.
export function storeOfPlace(job: Its, id?: string) {
  const places = placesOf(job), name = (p: typeof places[number]) => job.called?.[p.id] || p.depot?.name || plain(job, p);
  const place = places.find((p) => p.id === id);
  return place && { ...place, name: name(place), nth: places.some((p) => p !== place && name(p) === name(place)) ? ordinaryOf(job).findIndex((p) => p.id === id) + 1 || undefined : undefined };
}
// The place that a record means with its words, when only one can be meant.
export function placeCalled(job: Its, where?: string) {
  const its = where ? placesOf(job).filter((p) => plain(job, p) === where) : [];
  return its.length === 1 ? its[0].id : undefined;
}
