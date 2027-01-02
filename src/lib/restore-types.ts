import { type BoxKept, type DockFacts, inDocker } from "./drill-kinds";
import { isHeld } from "./held";
import type { DrillReady, DrillRecord, DrillStep, Job, JobType } from "./types";

// A backup that is put back to where its card takes it from, see restore.ts. First what is there now is backed up, then the kept one is tried out as in any restore test, and only then, once somebody said so, it is unpacked beside the original, checked and takes the place of what is there. Nothing here may need Node.
export type RestoreStepId = "find" | "dock" | "fetch" | "test" | "load" | "boot" | "look" | "make" | "save" | "tried" | "put"; // tried: the restore test of that file that went well, see drill.ts; find, fetch, test, make: it is unpacked beside the original; dock, load, boot, look: in Docker, only in records from before the test was one of those; make: what has to be made of a backup of a server before it can be put in place; save: what is there now is backed up first
export type RestoreStep = Omit<DrillStep, "id" | "result"> & { id: RestoreStepId; result: "ok" | "failed" | "stopped" | "none" };
export type RestoreResult = "ok" | "failed" | "stopped";
export type RestorePut = { at: string; old?: string; bytes?: number }; // at: the original folder; old: what was there is called so from now on, none when there was nothing; bytes: how big that is
export type RestoreRecord = {
  id: string; job: string; name: string; type: JobType; result: RestoreResult;
  at: string; durationMs: number; message: string; by: string;
  place?: string; where?: string; file?: string; folder?: true; packed?: number; // as in DrillRecord
  how?: "unzip"; // a kind that could have been tried out in Docker was only unpacked and looked at: whether its program starts is not known
  dock?: string; maker?: string; made?: string; facts?: DockFacts; box?: BoxKept; // the name of the PC whose Docker was used, the version of the program and what was in it
  files?: number; size?: number; last?: string; need?: number; free?: number;
  to?: string; // the new folder that it was unpacked to, when it was not put back to where it came from; then puts is only that one
  puts: RestorePut[]; saved?: string; // saved: the backup that was made of what was there before
  steps: RestoreStep[];
};
// Of a card with several original folders: where each of them is unpacked.
export type RestoreInto = { at: string; path: string };
// doing: what of the exchange it is at: the service goes off, the folders change places, it comes on again, the old folder is measured.
// dir: the folder that was chosen to restore into, in which "to" is the new one.
// works: the folders that were made to unpack into, as long as they are there.
// rests: a part is over and nothing runs until the next one is started. asks: so, and it is unpacked already, so that it only has to be put in place. pick: the backup that was chosen. said: why the last try of that did nothing.
export type RestoreLive = { share: number; stopping?: true; final?: true; rests?: true; asks?: true; pick?: { at: string; place?: string }; doing?: "off" | "swap" | "on" | "size"; said?: string; works?: string[]; into?: RestoreInto[]; dir?: string; done?: number; total?: number } & Pick<RestoreRecord, "job" | "at" | "name" | "type" | "where" | "file" | "packed" | "how" | "dock" | "puts" | "saved" | "steps" | "to">;
// tests: the last restore test of each file, of those that still count; waits: the cards whose test waits for its turn. None from a PC with an older version.
export type RestoreView = { records: RestoreRecord[]; now: RestoreLive | null; tests?: DrillRecord[]; waits?: string[] };
export type RestoreReady = Omit<DrillReady, "scoped" | "dir"> & { puts: string[]; into?: RestoreInto[]; service?: string; there: boolean; to?: string; no?: string; work?: string }; // no: why it cannot be the chosen folder; work: the folder that it would be unpacked into now, see workFor(); to: the new folder that will be made, when one was chosen to restore into, and then free is the room there; puts: the original folders; service: it is switched off meanwhile; there: there is something now

// Whether an original folder can get another name right now. used: by are the programs that keep it from that; denied: this account may not; unknown: it cannot be found out there. part: there is too much in it, not all of it was looked through.
// name: what the program calls itself, or the service that it is; program: its file; at: the first thing that it uses; off: it belongs to the service that is switched off for the restore, so it is not in the way.
export type Holder = { pid: number; name: string; program: string; at: string; off?: true };
export type HoldState = { at: string; state: "free" | "used" | "denied" | "unknown"; by: Holder[]; part?: true };

// The name of a folder that a backup is unpacked into, beside the original one: that one's and this, and from the second one on a number, as in "Source_restoring_2". Up to version 1308 it was this other one and eight letters by chance.
export const UNPACKS = "_restoring", UNPACKED = "_복원중_";
// What was there before is called so: that one's name, this and the time.
export const BEFORE = "_before-restore_";

// Why a backup cannot be put back from here; empty: it can.
export function cannotPut({ type, method }: Pick<Job, "type" | "method">): string {
  if (method === "sync") return "동기화 백업은 복원 없음";
  if (type === "folder" || inDocker(type) || (type === "svn" && method !== "dump")) return "";
  if (type === "svn") return "SVN 덤프는 아직 복원 불가";
  return isHeld(type) || type === "forgejo" || type === "gitlab" ? "원래 위치가 폴더가 아니라 아직 복원 불가" : "아직 복원 불가";
}
// What kind of place the backup before a restore goes to, when it is not where the card saves: a store for all backups, one for copies, or one of its own.
export type PreKind = "depot" | "copy" | "own";
