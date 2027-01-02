// What a cleanup is asked for with, before it deletes anything. For the page too, so nothing here may need Node.
export type Shown = { at: string; name: string; place?: string; bytes?: number | null };
// where, listed: said again, for a page that asks a version which does not know of it.
export type Preview = { token: string; where?: string; spot?: string; free?: true; listed?: true; cards: { id: string; name: string; store?: string; reason?: string; spared?: true; keep: Shown[]; remove: Shown[] }[] };
// spared: the newest one stays though it is too old. An older version does not know of it and deletes that one, too.
// Instead of every name: how many stay and go. size: null when one of them is not known, and known: of those that are; lost: why some cards are left out; stores: from how many something goes; mark: another one when others go.
export type PreviewSums = Omit<Preview, "cards"> & { sums: { kept: number; files: number; size: number | null; known?: number; lost: number; synced: number; spared?: number; stores?: number; mark: string } };
export function previewSums({ cards, ...its }: Preview, synced: (id: string) => boolean, digest: (value: unknown) => string = JSON.stringify): PreviewSums {
  const spared = cards.filter((card) => card.spared).length;
  // Live counts have no ticket and need no fingerprint.
  if (its.token === "") {
    let kept = 0, files = 0, lost = 0, apart = 0, known = 0, sure = true;
    for (const card of cards) {
      if (card.reason) { if (synced(card.id)) apart++; else lost++; continue; }
      kept += card.keep.length;
      files += card.remove.length;
      for (const { bytes } of card.remove) if (typeof bytes === "number") known += bytes; else sure = false;
    }
    return { ...its, sums: { kept, files, lost, synced: apart, size: sure ? known : null, known, spared, mark: "" } };
  }
  const goes = cards.flatMap((card) => card.remove), apart = cards.filter((card) => card.reason && synced(card.id)).length;
  return { ...its, sums: {
    kept: cards.reduce((n, card) => n + card.keep.length, 0), files: goes.length, size: goes.some((f) => typeof f.bytes !== "number") ? null : goes.reduce((n, f) => n + (f.bytes ?? 0), 0), known: goes.reduce((n, f) => n + (f.bytes ?? 0), 0),
    lost: cards.filter((card) => card.reason).length - apart, synced: apart, spared, mark: digest(cards.map((card) => [card.id, card.store, card.remove.map((f) => [f.place, f.name, f.at])])),
  } };
}
