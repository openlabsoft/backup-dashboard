import { useSyncExternalStore } from "react";
import { FIRST_PLACE } from "@/lib/places";
import { cloudName, fileOf, gb, needsTemp, placeName } from "@/lib/steps";
import type { Rec } from "@/lib/records";
import type { Act, JobView, LogEntry, RoomView, S3 } from "@/lib/types";

// Developer mode: what is only drawn, and nothing else. It lives in this page until it is closed or read again: the program, the disk, the clouds and the real backups never hear of it.
export const OURS = "virtual-";
export type Ends = "ok" | "failed" | "mixed"; // how their backups end
// A disk, or an account in a cloud. rest: what is on it that is no backup; used: how much was copied there by hand.
export type Disk = { id: string; name: string; cloud?: { s3?: Pick<S3, "kind"> }; total: number; rest: number; used?: (jobs: JobView[]) => number };
export type Pc = { id: string; name: string; online: boolean; behind: number; disks: Disk[] }; // behind: by how many versions it is older
type State = { transfers: { pc: string; act: Act; rec: Rec }[]; pcs: Pc[]; jobs: (JobView & { manual?: boolean })[]; ends: Ends; version: number | null }; // version: of this PC, which the others are told to have too

export let now: State = { transfers: [], pcs: [], jobs: [], ends: "mixed", version: null };
export const logs = new Map<string, LogEntry[]>(); // all there is of each, the newest first: the cards only have the latest
const RECENT = 3; // the same as LOG_KEEP in store.ts
const listeners = new Set<() => void>();
export const set = (next: Partial<State>) => { now = { ...now, ...next }; for (const tell of listeners) tell(); };
export const change = (id: string, next: Partial<JobView>) => set({ jobs: now.jobs.map((j) => (j.id === id ? { ...j, ...next } : j)) });
export const keepLog = (id: string, log: LogEntry[]) => { logs.set(id, log); return log.slice(0, RECENT); };
export const virtualPcName = (id?: string) => now.pcs.find((p) => p.id === id)?.name;
export const useVirtual = () => useSyncExternalStore((tell) => { listeners.add(tell); return () => listeners.delete(tell); }, () => now);

export const between = (from: number, to: number) => from + Math.random() * (to - from);
export const one = <T,>(all: T[]): T => all[Math.floor(Math.random() * all.length)];
export const isBusy = ({ status }: JobView) => status === "running" || status === "queued";
export const isLost = ({ drive }: JobView) => !!drive && drive.connection !== "ok";

// The backups of one that are still kept, the newest first.
export const keptOf = (job: JobView) => (logs.get(job.id) ?? []).filter((e) => e.ok && !e.gone && fileOf(e.message)).slice(0, job.count ?? 0);
export const sumOf = (log: LogEntry[]) => log.reduce((n, e) => n + (e.size ?? 0), 0);

export const SAVES = "D:", MAKES = "C:";
export const diskOf = ({ drive }: JobView) => (drive ? `cloud ${drive.s3?.kind ?? "google"}` : SAVES);
export const freeOf = (disk: Disk, jobs: JobView[]) => Math.max(0, disk.total - disk.rest - jobs.filter((j) => diskOf(j) === disk.id).reduce((n, j) => n + sumOf(keptOf(j)), 0) - (disk.used?.(jobs) ?? 0));

const SPARE = 1.2; // one can be bigger than the last: the same as in room.ts
// How much room there is for each on one PC, and what that makes of them. Counted as room.ts does, from the files that are only drawn: when one is deleted, there is more.
export function withRooms(pc: Pc, jobs: JobView[]): JobView[] {
  const room = new Map(pc.disks.map((disk) => {
    const its = jobs.filter((j) => (disk.id === MAKES ? needsTemp(j) : diskOf(j) === disk.id)), size = (j: JobView) => (j.size ?? 0) * SPARE;
    const stay = disk.id === MAKES ? 0 : its.reduce((n, j) => n + Math.max(0, j.keep - (j.count ?? 0)) * size(j), 0);
    return [disk.id, { total: disk.total, free: freeOf(disk, jobs), need: stay + Math.max(0, ...its.map(size)), cards: its.length, busy: its.some(isBusy) }];
  }));
  return jobs.map((job) => {
    const at = (id: string): RoomView => {
      const { total, free, need, cards, busy } = room.get(id)!;
      return { total, free, known: true, need, more: Math.max(0, need - free), short: busy ? 0 : free < (job.size ?? 0) * SPARE ? 2 : free < need ? 1 : 0, cards, disk: `${pc.id} ${id}` };
    };
    const rooms = { ...(!isLost(job) && { [FIRST_PLACE]: at(diskOf(job)) }), ...(needsTemp(job) && { temp: at(MAKES) }) };
    if (isBusy(job)) return { ...job, rooms };
    if (isLost(job)) return { ...job, rooms, status: "disconnected", detail: lostText(job) };
    const full = Object.entries(rooms).find(([, r]) => r.short === 2);
    return full ? { ...job, rooms, status: "space", detail: `${placeName(job, full[0])} 용량 부족. 약 ${gb(full[1].more)} 더 필요` } : { ...job, rooms };
  });
}
export const lostText = (job: JobView) => (job.drive?.s3 ? `${cloudName(job.drive)} 연결 끊김. 설정에서 다시 연결 필요` : "구글 드라이브 API 연결 끊김. 설정에서 다시 연결 필요");
