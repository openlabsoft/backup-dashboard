import { type Egg, fileId, type Spot } from "./file-eggs";
import { storeKey } from "./file-stores";
import { placesOf, STORE_PLACE } from "./places";
import { cloudName } from "./steps";
import type { Drive, JobView } from "./types";
import { permanentName } from "./words";

// A card has a line for each store its backups lie in: first the places it saves to, then its permanent stores, then those of other PCs that hold copies of it.
export type Lane = { key: string; copy: boolean; pc: string; depot?: string; name: string; drive?: Pick<Drive, "s3"> };
export type LaneView = Lane & { n: number; bytes: number };

const keyOf = (copy: boolean, pc: string, id: string) => JSON.stringify([copy ? "copy" : "place", pc, id]);
// The folder of a store can be another one than before: it is the same store.
const own = (id: string) => (id.startsWith(STORE_PLACE) ? id.split(" ", 2).join(" ") : id);
export const laneOf = ({ copy, pc, id, file }: Spot) => keyOf(copy, pc, copy ? file.depot ?? own(id) : id);
// Of a virtual card, which goes by the rule: the store of a key as far as its files know it.
export function storeOfLane(key: string): string | undefined { const [kind, pc, id] = JSON.parse(key) as string[]; return kind === "copy" ? storeKey(pc, id) : undefined; }
const mark = (drive?: Pick<Drive, "s3">) => (drive ? { drive: drive.s3 ? { s3: { kind: drive.s3.kind } as Drive["s3"] } : {} } : {});

// Those that are set on the card, also when nothing lies there.
export function lanesOf(job: JobView): Lane[] {
  const pc = job.pc ?? "", all: Lane[] = placesOf(job).filter(({ dest, drive, depot }) => dest || drive || depot).map(({ id, dest, drive, depot }) => ({ key: keyOf(false, pc, id), copy: false, pc, ...(depot && { depot: depot.id }), name: job.called?.[id] || (drive ? cloudName(drive) : dest), ...mark(drive) }));
  (job.stores ?? []).forEach(({ id, name, depot }, i) => all.push({ key: keyOf(true, pc, depot?.id ?? `${STORE_PLACE}${id}`), copy: true, pc, ...(depot && { depot: depot.id }), name: permanentName(name) || depot?.name || `영구 저장소 ${i + 1}` }));
  for (const { id, title, drive } of job.cloudStores ?? []) all.push({ key: keyOf(true, pc, id), copy: true, pc, depot: id, name: title, ...mark(drive) });
  return [...new Map(all.map((one) => [one.key, one])).values()];
}
export const laneAt = (s: Spot): Lane => ({ key: laneOf(s), copy: s.copy, pc: s.pc, ...(s.file.depot && { depot: s.file.depot }), name: s.name, ...mark(s.drive) });

// One file by itself, with the number of its backup. also: where else the same backup lies.
export const laneEgg = (egg: Egg, spot: Spot): Egg => ({
  ...egg, id: JSON.stringify([laneOf(spot), egg.id, fileId(egg.job.id, spot)]), spots: [spot], also: egg.spots.filter((s) => s !== spot),
  name: spot.file.name, size: spot.file.bytes, drill: spot.file.drill, shapes: [spot.form.shape],
});
