import { type Place, placesOf } from "./places";
import { fileOf } from "./steps";
import type { FileKind, Job, LogEntry } from "./types";

// What kind of file a backup is: the form it was set to, and what became of it at each place. Written down with every new backup; for an older one it is told from its name, and from how the backup is set up now.
// Every egg has the colour of it, see --egg-… in globals.css.
export const FILE_KINDS: [FileKind, string][] = [["zip", "폴더 압축"], ["split", "나눈 파일"], ["dump", "덤프"], ["folder", "폴더 그대로"], ["sync", "하나만 두고 맞추기"]];

const WAYS: Record<NonNullable<Job["method"]>, FileKind> = { zip: "zip", copy: "folder", hotcopy: "folder", dump: "dump", checkpoint: "dump", sync: "sync" };
const formOf = ({ type, method }: Pick<Job, "type" | "method">): FileKind =>
  method ? WAYS[method] : type === "folder" || type === "svn" ? "folder" : type === "docker" || type === "jenkins" ? "zip" : "dump";

type Told = Pick<LogEntry, "message" | "names" | "size" | "kinds">;
export const nameAt = (entry: Pick<LogEntry, "message" | "names">, place: string) => (entry.names ? entry.names[place] : fileOf(entry.message));
const inParts = (message: string) => /파일을 \d+개로 나눠 /.test(message); // as to-cloud.ts says it

// `said`: what was told of this one place, when it is known.
export function kindAt(job: Pick<Job, "type" | "method">, entry: Told, { id, drive }: Pick<Place, "id" | "drive">, said = entry.names ? undefined : entry.message): FileKind {
  const known = entry.kinds?.[id], form = formOf(job), name = nameAt(entry, id);
  if (known) return known;
  if (!name) return form;
  if (!name.endsWith(".zip")) return job.method === "zip" ? "folder" : form; // Docker and Jenkins: a folder with the compressed files in it
  if (said !== undefined ? inParts(said) : drive?.split && drive.splitGb && (entry.size ?? 0) > drive.splitGb * 1024 ** 3) return "split";
  return form === "folder" || form === "sync" ? "zip" : form; // a folder that was packed to be sent
}

// For the log, when a backup has ended. `saved`: what each of several places told.
export function kindsOf(job: Job, entry: Told, saved?: Record<string, { message: string }>): LogEntry["kinds"] {
  const all = placesOf(job).flatMap((place) => (nameAt(entry, place.id) ? [[place.id, kindAt(job, entry, place, saved?.[place.id]?.message ?? entry.message)] as const] : []));
  return all.length ? Object.fromEntries(all) : undefined;
}
