import type { Depot, Drive, In, Job, Store } from "./types";

// A backup can go to several places. The first one is in the job itself, the others are in `more`. Nothing here may need Node.
export const FIRST_PLACE = "first";
// What the activity says when kept files were copied or moved by hand. The time of it tells which files in a copy store were there then.
export const isCopied = (text: string) => /^백업 파일 (복사|이동) /.test(text);
export const STORE_PLACE = "store "; // before the id of a copy store, where something lies in one
export type Place = { id: string; placeOff?: true; dest: string; drive?: Drive; depot?: In };
type Placed = Pick<Job, "dest" | "drive" | "depot" | "more" | "placeId" | "placeOff"> & Partial<Pick<Job, "called">>;

export const placesOf = ({ dest, drive, depot, more, placeId, placeOff }: Placed): Place[] => [{ id: placeId ?? FIRST_PLACE, ...(placeOff && { placeOff }), dest, drive, ...(depot && { depot }) }, ...(more ?? [])];
// What a place is called: the name it was given, or its number.
export function titleOf(job: Placed, id: string) {
  const places = placesOf(job), i = places.findIndex((p) => p.id === id);
  return job.called?.[id] || (places.length > 1 ? `저장 위치 ${i + 1}` : "최종 저장 위치");
}
export const isMany = (job: { more?: unknown[] }) => !!job.more?.length;
// The backup as if it went only to this place.
export const only = <T extends Placed>(job: T, { dest, drive, depot, placeOff }: Omit<Place, "id">): T => ({ ...job, dest, drive, depot, placeOff, more: undefined });
export const spread = <T extends Placed>(job: T): T[] => placesOf(job).map((place) => only(job, place));
// As if it went only to the one with this id; without one, or with one that is gone, to the first.
export const placed = <T extends Placed>(job: T, id?: unknown): T => only(job, placesOf(job).find((p) => p.id === id) ?? job);
// All of them as they are saved, to change something in them.
export const drivesOf = (jobs: Placed[]) => jobs.flatMap((job) => placesOf(job).flatMap(({ drive }) => drive ?? []));
// With those of the stores that all backups can use: a connection is renewed and lost for all that share it.
export const drivesIn = ({ jobs, depots, cardClouds }: { jobs: Placed[]; depots?: Depot[]; cardClouds?: Depot[] }) => [...drivesOf(jobs), ...[...depots ?? [], ...cardClouds ?? []].flatMap(({ drive }) => drive ?? [])];

// The id in the address of a folder in Google Drive.
export const folderIn = (address: string) => address.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?(?:[?#]\S*)?$/)?.[1];

export const tailParts = (raw: string) => raw.split(/[\\/]+/).filter(Boolean).map((part) => part.trim().normalize("NFC"));
export function overlaps(a: string, b: string) {
  const key = (s: string) => s.normalize("NFC").toUpperCase() + "/";
  return key(a).startsWith(key(b)) || key(b).startsWith(key(a));
}

// A folder that is called after a backup.
export const folderFor = (job: Pick<Job, "id" | "name">) => job.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim().replace(/[. ]+$/, "") || job.id;
// Before the id of a copy store of the card alone, where its folder there is meant like one in a store for all.
export const OWN = "own-";
// The one that a backup has in a copy store.
export const storeSub = (job: Pick<Job, "id" | "name">, store: Store) => store.depot?.sub || store.tail?.sub || folderFor(job);
export const storeSubs = (job: Job, store: Store) => [storeSub(job, store), ...(store.depot ?? store.tail)?.previous?.map((p) => p.sub) ?? []];
