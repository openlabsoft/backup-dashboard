import path from "node:path";
import type { Job } from "./types";
import { signsIn } from "./steps";

// Current first, then older folders. Never put these in the list of write targets.
export function foldersOf(job: Job): Job[] {
  const link = job.depot;
  if (!link?.previous?.length) return [job];
  const { drive } = job;
  const depth = link.sub.split("/").length;
  const at = (sub: string, address?: string): Job => {
    const depot = { ...link, previous: undefined, sub };
    if (!drive) return { ...job, depot, dest: path.join(path.resolve(job.dest, ...Array<string>(depth).fill("..")), sub) };
    if (!drive.s3) return { ...job, depot, drive: { ...drive, folder: address! } };
    const prefix = [...drive.s3.prefix.split("/").slice(0, -depth), sub].join("/");
    return { ...job, depot, drive: { ...drive, s3: { ...drive.s3, prefix }, folder: signsIn(drive.s3) ? prefix : drive.s3.bucket + "/" + prefix } };
  };
  return [at(link.sub, drive?.folder), ...link.previous.toReversed().map((p) => at(p.sub, p.address))];
}
