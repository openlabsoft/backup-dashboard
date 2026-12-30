// One PC reports only files of the requested backup card. A filename may differ by source location.
export type StoredCopy = { name: string; bytes?: number; made?: string; title: string };

export function sameCopy(a: { bytes?: number; made?: string }, b: { bytes?: number; made?: string }) {
  return (a.bytes === undefined || b.bytes === undefined || a.bytes === b.bytes)
    && (!a.made || !b.made || a.made === b.made);
}
