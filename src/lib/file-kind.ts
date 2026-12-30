import { type Place, placesOf } from "./places";
import { fileOf } from "./steps";
import type { FileKind, Job, LogEntry } from "./types";

// What kind of file a backup is: the form it was set to, and what became of it at each place. Written down with every new backup; for an older one it is told from its name, and from how the backup is set up now.
// What it looks like where it lies is one of three, and nothing but that gives an egg its colour, see --egg-… in globals.css: one compressed file, one in parts, or a folder.
export type Shape = "whole" | "split" | "folder";
export const SHAPES: [Shape, string][] = [["whole", "통 zip"], ["split", "분할 zip"], ["folder", "폴더"]];
export type Form = { shape: Shape; parts?: number }; // parts: how many, when that is known

const WAYS: Record<NonNullable<Job["method"]>, FileKind> = { zip: "zip", copy: "folder", hotcopy: "folder", dump: "dump", checkpoint: "dump", sync: "sync" };
const formOf = ({ type, method }: Pick<Job, "type" | "method">): FileKind =>
  method ? WAYS[method] : type === "folder" || type === "svn" ? "folder" : type === "docker" || type === "jenkins" ? "zip" : "dump";

type Told = Pick<LogEntry, "message" | "names" | "size" | "kinds" | "parts">;
export const nameAt = (entry: Pick<LogEntry, "message" | "names">, place: string) => (entry.names ? entry.names[place] : fileOf(entry.message));
const inParts = (message: string) => Number(/파일을 (\d+)개로 나눠 /.exec(message)?.[1] ?? 0); // as to-cloud.ts says it

// `said`: what was told of this one place, when it is known.
export function kindAt(job: Pick<Job, "type" | "method">, entry: Told, { id, drive }: Pick<Place, "id" | "drive">, said = entry.names ? undefined : entry.message): FileKind {
  const known = entry.kinds?.[id], form = formOf(job), name = nameAt(entry, id);
  if (known) return known;
  if (!name) return form;
  if (!name.endsWith(".zip")) return job.method === "zip" ? "folder" : form; // Docker and Jenkins: a folder with the compressed files in it
  if (said !== undefined ? inParts(said) : drive?.split && drive.splitGb && (entry.size ?? 0) > drive.splitGb * 1024 ** 3) return "split";
  return form === "folder" || form === "sync" ? "zip" : form; // a folder that was packed to be sent
}

// `parts`: how many files were really found there. `copy`: it lies in a copy store, where the parts are one file again.
export function formAt(job: Pick<Job, "type" | "method">, entry: Told, place: Pick<Place, "id" | "drive">, { parts, copy }: { parts?: number; copy?: boolean } = {}): Form {
  const kind = kindAt(job, entry, place), whole = !!(copy ? fileOf(entry.message) : nameAt(entry, place.id))?.endsWith(".zip");
  if (kind === "sync" || !whole) return { shape: "folder" };
  if (copy || (kind !== "split" && !(parts && parts > 1))) return { shape: "whole" };
  const many = parts ?? entry.parts?.[place.id] ?? (entry.names ? 0 : inParts(entry.message));
  return { shape: "split", ...(many > 1 && { parts: many }) };
}
const last = (parts: number) => String(parts).padStart(3, "0");
export const wordOf = ({ shape, parts }: Form) => (shape === "whole" ? "통 zip" : shape === "folder" ? "폴더" : parts ? `분할 zip 001 ~ ${last(parts)}` : "분할 zip");
// As the files are called there.
export const filesIn = (name: string, { shape, parts }: Form) => (shape === "split" && parts ? `${name}.001 ~ .${last(parts)}` : name);

// How many parts it was sent in, for the log.
export function partsOf(job: Job, entry: Told, saved?: Record<string, { message: string }>): LogEntry["parts"] {
  const all = placesOf(job).flatMap(({ id }) => { const n = nameAt(entry, id) ? inParts(saved?.[id]?.message ?? entry.message) : 0; return n > 1 ? [[id, n] as const] : []; });
  return all.length ? Object.fromEntries(all) : undefined;
}

// For the log, when a backup has ended. `saved`: what each of several places told.
export function kindsOf(job: Job, entry: Told, saved?: Record<string, { message: string }>): LogEntry["kinds"] {
  const all = placesOf(job).flatMap((place) => (nameAt(entry, place.id) ? [[place.id, kindAt(job, entry, place, saved?.[place.id]?.message ?? entry.message)] as const] : []));
  return all.length ? Object.fromEntries(all) : undefined;
}
