import { permanentName } from "./words";
import path from "node:path";
import { cloudAt, folderFor, placesOf, storeSub, type Place } from "./places";
import { fold, windows } from "./platform";
import { signsIn } from "./steps";
import type { CardCloud, Depot, Job } from "./types";

// What a place of a backup is when it lies in a store that all backups can use. The place itself says where, as every other one does: the link only stands beside it.
export const DEPOT = "depot-"; // before the id of a store where the id of a backup is asked for
// The store as if it were a backup that goes there: so its connection and its room are looked after in the same way.
export const asJob = ({ id, name, dest, drive }: Depot): Job => ({ id: DEPOT + id, type: "folder", name, source: "", address: "", program: "", dest, drive, days: 0, keep: 0, enabled: false, draft: true });
export const depotOf = (depots: Depot[] | undefined, id: unknown) => (typeof id === "string" && id.startsWith(DEPOT) ? depots?.find((one) => DEPOT + one.id === id) : undefined);
type CloudData = { depots?: Depot[]; cardClouds?: CardCloud[] };
export const allStores = ({ depots = [], cardClouds = [] }: CloudData): Depot[] => [...depots, ...cardClouds.filter((s) => !s.link)];
export const forCard = (data: CloudData, owner: string, place?: unknown) => data.cardClouds?.find((s) => !s.link && s.owner === owner && place === "copy_" + s.key);
export const ownStore = (d: Depot, job: string) => !("owner" in d) || d.owner === job;
// The two kinds are counted each by itself.
export const titled = (depots: Depot[], depot: Depot) => {
  const { id, name, copy } = depot;
  if (name) return copy ? permanentName(name) : name;
  if ("position" in depot) return `영구 저장소 ${Number(depot.position) + 1}`;
  const nth = depots.filter((one) => !one.copy === !copy).findIndex((one) => one.id === id) + 1;
  return copy ? `영구 저장소 ${nth}` : `백업 저장소 ${nth}`;
};

const slash = windows ? "\\" : "/";
export const key = (at: string) => `${windows ? at.toLowerCase().replace(/\\+$/, "") : fold(at).replace(/\/+$/, "")}${slash}`;
export const within = (a: string, b: string) => key(a).startsWith(key(b)) || key(b).startsWith(key(a));

// `address`: of the folder of this backup in Google Drive. files: it goes there as a folder.
export function inside({ dest, drive }: Depot, sub: string, files: boolean, address?: string): Pick<Place, "dest" | "drive"> {
  if (!drive) return { dest: dest && sub ? path.join(dest, sub) : dest };
  const how = { split: !files && !!drive.split, splitGb: files ? undefined : drive.splitGb, ...(files && { files }) };
  const { s3, ...all } = drive, rest = { ...all };
  delete rest.files;
  if (!s3) return { dest: "", drive: { ...rest, folder: address ?? drive.folder, ...how } };
  const prefix = [s3.prefix, sub].filter(Boolean).join("/");
  return { dest: "", drive: { ...rest, s3: { ...s3, prefix }, folder: signsIn(s3) ? prefix || "/" : [s3.bucket, prefix].filter(Boolean).join("/"), ...how } };
}

export type Use = { job: Job; place?: string; store?: string; sub: string };
export const usesOf = (id: string, jobs: Job[]): Use[] => jobs.flatMap((job) => [
  ...placesOf(job).flatMap((p) => (p.depot?.id === id ? [{ job, place: p.id, sub: p.depot.sub }] : [])),
  ...(job.stores ?? []).flatMap((s) => (s.depot?.id === id ? [{ job, store: s.id, sub: s.depot.sub }] : [])),
]);

// The folder of a backup in a store: called after the backup, with a number when that is taken. It stays when the backup is renamed. `paths`: folders of this backup that it must not touch.
export function freeSub(depot: Depot, job: Pick<Job, "id" | "name">, jobs: Job[], paths: string[] = [], reserved: string[] = []): string {
  const others = jobs.filter((j) => j.id !== job.id), subs = others.flatMap((j) => [...placesOf(j), ...j.stores ?? []].flatMap(({ depot: link }) =>
    link?.id === depot.id ? [link, ...link.previous ?? []].map((p) => fold(p.sub.split("/")[0]).toLowerCase()) : []));
  for (const sub of reserved) subs.push(fold(sub.split("/")[0]).toLowerCase());
  const theirs = depot.drive ? [] : [...paths, ...others.flatMap((j) => [j.source, ...(j.also ?? []), ...placesOf(j).map((p) => p.dest), ...(j.stores ?? []).map((s) => s.dest && path.join(s.dest, storeSub(j, s)))])].filter(Boolean);
  // Another store for all can be the same cloud folder. In Google Drive a folder is known by its id, not by its name.
  const clouds = depot.drive?.s3 ? others.flatMap((j) => placesOf(j).flatMap((p) => (p.drive?.s3 && cloudAt(p.drive)?.toLowerCase()) || [])) : [];
  const has = (sub: string) => { const at = cloudAt(inside(depot, sub, false).drive!)!.toLowerCase(); return clouds.some((one) => one.startsWith(at)); };
  const base = folderFor(job);
  for (let n = 1; n < 100; n++) {
    const sub = n === 1 ? base : `${base} ${n}`;
    if (!subs.includes(fold(sub).toLowerCase()) && !(clouds.length && has(sub)) && !theirs.some((at) => within(at, path.join(depot.dest, sub)))) return sub;
  }
  return base;
}
