import { placesOf } from "../places";
import { needsTemp } from "../steps";
import type { JobView, Took } from "../types";
import { copiesOf } from "./stores";
import { keptSize, sumOf } from "./world";

// What the folders of a virtual card take up, as takes() in ../takes.ts tells it of a real one.
export function virtualTakes(job: JobView): Record<string, Took> {
  const sum = (files: number, bytes: number) => ({ state: "done" as const, files, bytes });
  return { ...(needsTemp(job) && { temp: { ...sum(0, 0), own: { files: 0, bytes: 0 } } }), ...Object.fromEntries(placesOf(job).map((p) => [p.id, sum(job.count ?? 0, keptSize(job))])), ...Object.fromEntries(copiesOf(job).map(({ place, files }) => [place, sum(files.length, sumOf(files))])) };
}
