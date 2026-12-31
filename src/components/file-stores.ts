import { cloudName } from "@/lib/steps";
import type { Egg, Shelf, Spot } from "./files-of";

export const placeOf = (s: Spot) => (s.drive ? s.spot.id : `${s.pc} ${s.spot.id}`);

export function storageOptions(shelves: Shelf[], pcOf?: (job: { pc?: string }) => string) {
  const names = new Map<string, string>();
  for (const { eggs } of shelves) for (const egg of eggs) for (const s of egg.spots) {
    const parts = s.drive ? [cloudName(s.spot.cloud), s.spot.about] : [s.spot.name, pcOf?.({ pc: s.pc })];
    names.set(placeOf(s), parts.filter(Boolean).join("\u2002"));
  }
  return [...names].sort((a, b) => a[1].localeCompare(b[1]));
}

export type TimelineRow = { id: string; shelf: Shelf; eggs: Egg[] };
export const storeKey = (pc: string, id: string) => JSON.stringify([pc, id]);

// Keep each physical file on its own store's timeline. The same backup may also have
// another name, size and drill result at a different destination.
export function byStore(rows: TimelineRow[], selected: (spot: Spot) => boolean) {
  const groups = new Map<string, TimelineRow[]>();
  for (const { shelf, eggs } of rows) {
    const local = new Map<string, Egg[]>();
    for (const egg of eggs) for (const spot of egg.spots) {
      const { file } = spot;
      if (!file.depot || !selected(spot)) continue;
      const key = storeKey(spot.pc, file.depot);
      if (!local.has(key)) local.set(key, []);
      local.get(key)!.push({
        ...egg, id: JSON.stringify([key, egg.id, spot.id, file.name]), spots: [spot],
        name: file.name, size: file.bytes, drill: file.drill, shapes: [spot.form.shape],
        // The shared bubble's file actions operate across all primary destinations.
        main: !spot.copy && !shelf.job.more?.length ? egg.main : undefined,
      });
    }
    for (const [key, files] of local) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push({ id: JSON.stringify([key, shelf.job.id]), shelf, eggs: files });
    }
  }
  return groups;
}
