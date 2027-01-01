import { useSyncExternalStore } from "react";
import { tr } from "@/i18n";
import { folderFor, folderIn } from "@/lib/places";
import { signsIn } from "@/lib/steps";
import type { DepotView, Drive, Job, JobView, S3, Way } from "@/lib/types";
import { join } from "./depots";
import { storeOf } from "./stores";

// Where a place lies, in words a person knows: its kind, and the way to its folder.

// Of folders in Google Drive that were tested here, by their ids: the program tells the others with what is saved.
const learned = new Map<string, Way>(), waiting = new Set<() => void>();
export function learn(job: string, address: string, way: Way) {
  const id = folderIn(address.trim());
  if (!id) return;
  learned.set(job + ":" + id, way);
  for (const tell of waiting) tell();
}
const follow = (tell: () => void) => { waiting.add(tell); return () => { waiting.delete(tell); }; };
// The way to what this address stands for: what was read last. `saved`: a place that may have the same address.
export function useWay(job: string, address: string, saved?: Drive): Way | undefined {
  const here = useSyncExternalStore(follow, () => learned.get(job + ":" + (folderIn(address) ?? ""))), there = saved && !saved.s3 && saved.folder === address ? saved.way : undefined;
  return here && there ? (here.at > there.at ? here : there) : here ?? there;
}

// `head`: all but the last folder, which is cut at its start when there is no room; `last`: that one. whole: for the bubble.
export type Path = { head: string; last: string };
const STEP = " > ";
export const wholeOf = ({ head, last }: Path) => head + last;
const stepsOf = (names: string[]): Path => ({ head: names.slice(0, -1).map((name) => name + STEP).join(""), last: names.at(-1) ?? "" });
export const cut = (at: string): Path => { const last = at.match(/[^\\/]+[\\/]*$/)?.[0] ?? at; return { head: at.slice(0, at.length - last.length), last }; };
export const pathOfWay = (way: Way): Path => stepsOf([...(way.mine ? [tr("내 드라이브")] : []), ...way.names]);

// What was filled in for a place, and what is known of its folder in Google Drive.
export type Filled = { storage: string; dest: string; address: string; bucket: string; prefix: string };
export const filledOf = (place: { dest: string; drive?: Drive }): Filled => {
  const s3 = place.drive?.s3;
  return { storage: storeOf(place), dest: place.dest, address: place.drive && !s3 ? place.drive.folder : "", bucket: s3?.bucket ?? "", prefix: s3?.prefix ?? "" };
};
export const EMPTY: Filled = { storage: "folder", dest: "", address: "", bucket: "", prefix: "" };
// From the fields as they are now.
const FIELDS = { storage: "storage", dest: "dest", address: "driveFolder", bucket: "s3Bucket", prefix: "s3Prefix" } as const;
export const filledIn = (box: Element): Filled => Object.fromEntries(Object.entries(FIELDS).map(([key, name]) => [key, box.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)?.value.trim() ?? ""])) as Filled;

// Nothing for a folder that is not chosen yet, and for a cloud whose folder is not. An address that is not known by its names is said without what all of them begin with.
export function pathOf({ storage, dest, address, bucket, prefix }: Filled, way?: Way): Path | undefined {
  if (storage === "folder") return dest ? cut(dest) : undefined;
  if (storage === "drive") {
    const id = folderIn(address);
    return way ? pathOfWay(way) : id ? { head: "drive.google.com/…/", last: id.slice(-10) } : undefined;
  }
  if (signsIn({ kind: storage as S3["kind"] })) return prefix ? stepsOf(prefix.split("/").filter(Boolean)) : { head: "", last: "/" };
  return bucket ? cut([bucket, prefix].filter(Boolean).join("/")) : undefined;
}

// Of a store that all backups can use: with the folder this backup will get in it.
export function inDepot(depot: DepotView, job: Job, sub = folderFor(job)): Filled {
  const all = filledOf(depot);
  return { ...all, dest: all.dest && join(all.dest, sub, (job as JobView).pc), prefix: [all.prefix, sub].filter(Boolean).join("/") };
}
export const wayIn = (depot: DepotView, job: Job, sub = job.depot?.id === depot.id ? job.depot.sub : folderFor(job)): Way | undefined => { const way = depot.drive?.way; return way && { ...way, names: [...way.names, ...sub.split("/")] }; };
