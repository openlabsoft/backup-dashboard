import type { Went } from "./cancel";
import { fileOf } from "./steps";
import { readHistory } from "./store";
import type { LogEntry, Out } from "./types";

// What is written down of the older backups that a run deleted. They count as much as they did when they were made, so that both can be held against each other.
export function outOf(log: LogEntry[], went: Went[]): Out | undefined {
  if (!went.length) return undefined;
  const sizes = went.map(({ name, bytes }) => log.find((e) => e.ok && (fileOf(e.message) === name || Object.values(e.names ?? {}).includes(name)))?.size ?? bytes);
  const blind = sizes.filter((size) => size === undefined).length;
  return { n: went.length, size: sizes.reduce<number>((n, size) => n + (size ?? 0), 0), ...(blind && { blind }) };
}
export const outNow = async (id: string, went: Went[]) => (went.length ? outOf(await readHistory(id).catch(() => []), went) : undefined);
