import { archivedOf, EVERY } from "./archive-plan";
import { calledOn } from "./depots";
import { kindOf } from "./relay-eggs";
import { faultText } from "./relay-pcs";
import { safe } from "./relay-read";
import type { Data } from "./store";
import type { Archive, Job } from "./types";

// What the phone is told of a permanent store of a card where backups are kept by themselves. made: the backup that came last; count: how many are there; why: what went wrong the last time.
export type KeptThere = Pick<Archive, "every" | "keep"> & { made?: string; count: number; why?: string };

// Only for the stores where it is on, by the ids that the phone knows them by. A cloud of the card that has no file yet is in no list of files: `empty` makes its line.
export function withArchive<T extends { id: string; archive?: KeptThere }>(d: Data, job: Job, lines: T[], empty: (one: { id: string; name: string; kind: string }) => T): T[] {
  if (!job.archive || job.method === "sync") return lines;
  const now = archivedOf(job, d.archived?.[job.id]), all = [...lines];
  const put = (id: string, key: string, line?: () => T) => {
    const rule = job.archive![key];
    if (!rule) return;
    const { made, count = 0, why } = now[key] ?? {}, archive = cleanKept({ every: rule.every, keep: rule.keep, made, count, why }), i = all.findIndex((one) => one.id === id);
    if (i >= 0) all[i] = { ...all[i], archive };
    else if (line) all.push({ ...line(), archive });
  };
  for (const s of job.stores ?? []) put(s.depot?.id ?? `${job.id}:store:${s.id}`, s.id);
  for (const s of d.cardClouds ?? []) {
    const depot = s.owner === job.id && (s.link ? d.depots?.find((one) => one.id === s.link) : s);
    if (depot) put(depot.id, s.key, () => empty({ id: depot.id, name: safe(calledOn(d, s), "영구 저장소"), kind: kindOf(depot.drive) }));
  }
  return all;
}

// Only these fields may go to the phone, also from a connected PC.
export function cleanKept(one?: Partial<KeptThere>): KeptThere | undefined {
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0, made = Date.parse(one?.made ?? "");
  if (!one || !EVERY.some((every) => every === one.every)) return;
  return { every: one.every!, ...(whole(one.keep) && one.keep && { keep: one.keep }), ...(Number.isFinite(made) && { made: new Date(made).toISOString() }), count: whole(one.count) ? one.count : 0, ...(typeof one.why === "string" && one.why && { why: faultText(one.why, "복사 실패") }) };
}
