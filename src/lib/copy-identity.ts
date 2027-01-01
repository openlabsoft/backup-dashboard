import type { LogEntry } from "./types";

// How big the file of a backup is, as its log says. With several places that is only known when the same file went to all of them.
export const sizeIn = (e: LogEntry | undefined, one: boolean) => (e && (one || (e.names && new Set(Object.values(e.names)).size === 1)) ? e.size : undefined);

// One PC reports only files of the requested backup card. A filename may differ by source location.
export type StoredCopy = { name: string; bytes?: number; made?: string; title: string };

export function sameCopy(a: { bytes?: number; made?: string }, b: { bytes?: number; made?: string }) {
  return (a.bytes === undefined || b.bytes === undefined || a.bytes === b.bytes)
    && (!a.made || !b.made || a.made === b.made);
}
