import { outOf } from "./chain";
import { linksOf } from "./chain-log";
import { lockedHere, lostHere } from "./file-marks";
import type { Job } from "./types";

// Takes away what is over the number to keep at the one place of the job, the newest first: what is left can be restored at any moment. What is locked is looked at before each one that goes. items: the newest first. Gives back what is left.
export async function trim<T extends { name: string; good: boolean }>(job: Job, items: T[], drop: (one: T) => Promise<void>): Promise<T[]> {
  const links = await linksOf(job.id);
  for (let left = items; ;) {
    const [name] = outOf(left, job.keep, links, await lockedHere(job)), one = name && left.find((i) => i.name === name);
    if (!one) return left;
    await drop(one);
    await lostHere(job, name);
    left = left.filter((i) => i !== one);
  }
}
