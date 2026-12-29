import fs from "node:fs/promises";
import path from "node:path";
import { fold } from "./platform";
import { alsoOf } from "./steps";
import type { Job } from "./types";

// A Gitea can keep its repositories or its database outside of its folder. With such folders added, each of them, and the folder of Gitea itself,
// has a folder of its own in the backup, and a text beside them says where each one belongs.
export type Part = { from: string; as: string }; // as: empty for the only one, which is the backup itself
export const TOLD = "원래 위치.txt";

export function partsOf(job: Job): Part[] {
  const also = alsoOf(job);
  if (!also.length) return [{ from: job.source, as: "" }];
  const taken = new Set<string>([fold(TOLD)]);
  return [job.source, ...also].map((from) => {
    const name = path.basename(path.normalize(from)) || "드라이브"; // a whole drive has no name
    let as = name;
    for (let n = 2; taken.has(fold(as)); n++) as = `${name}-${n}`;
    taken.add(fold(as));
    return { from, as };
  });
}
export const toldOf = (parts: Part[]) => (parts[0].as ? parts.map(({ from, as }) => `${as}  →  ${from}\r\n`).join("") : "");

// An older backup that is brought up to date can have been made with other folders.
export async function onlyParts(work: string, parts: Part[]) {
  if (!parts[0].as) return;
  const wanted = new Set(parts.map(({ as }) => fold(as)));
  for (const name of await fs.readdir(work)) if (!wanted.has(fold(name))) await fs.rm(path.join(work, name), { recursive: true, force: true, maxRetries: 3 });
}
export async function tellParts(work: string, parts: Part[]) {
  const told = toldOf(parts);
  if (told) await fs.writeFile(path.join(work, TOLD), told);
}
