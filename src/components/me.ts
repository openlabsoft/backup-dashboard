import { type Limits, MOST } from "@/lib/limits";
import type { Level, System } from "@/lib/types";

// stay: the administrator was just chosen and wants the dashboard to start with the PC.
// Who is signed in: set before anything of the dashboard is drawn. The server checks every request again.
export const me: { name: string; level: Level; here: boolean; opens: boolean; system: System; stay?: boolean } = { name: "", level: "view", here: false, opens: false, system: "windows" };

// The other PCs on the page, and on which one each backup is. `there`: the PC whose settings are open, empty for this one.
export type On = { pc?: string };
const limits = new Map<string, Limits>(), called = new Map<string, string>();
const systems = new Map<string, System>(), owner = new Map<string, string>();
const there = { pc: "" };
const fresh = new Map<string, string>(); // of what is only on the page yet
export const belongs = (id: string, pc: string) => { fresh.set(id, pc); };
export const visit = (pc = "") => { there.pc = pc; };
export const visited = () => there.pc;
export function learn(pcs: { id: string; name: string; system: System; limits?: Limits }[], all: ({ id: string } & On)[]) {
  systems.clear();
  owner.clear();
  limits.clear();
  for (const { id, name, system, limits: its } of pcs) {
    called.set(id, name);
    if (id) systems.set(id, system);
    if (its) limits.set(id, its);
  }
  for (const { id, pc } of all) if (pc) owner.set(id, pc);
}
// What a request about a backup, or about the PC whose settings are open, has to be sent to.
export function to(url: string, body?: unknown): string {
  const job = /^\/api\/jobs\/([\w-]+)/.exec(url)?.[1] ?? (body as { job?: string } | undefined)?.job;
  const pc = (job && (owner.get(job) ?? fresh.get(job))) || (!job && url.startsWith("/api/check") ? there.pc : "");
  return pc ? at(pc, url) : url;
}
// The PC that this browser runs on, of which the explorer shows the folders that were chosen in it, see explorer/own.ts. Nothing of them is ever asked of a program.
export const OWN = "own:", ONLY_LOOK = "브라우저 PC의 폴더는 보기만 가능";
export function at(pc: string | undefined, url: string) {
  if (pc === OWN) throw new Error(ONLY_LOOK);
  return pc ? `/api/pc/${pc}${url}` : url;
}

export const callPc = (id: string, name: string) => { called.set(id, name); };
export const pcNameOf = (pc = "") => called.get(pc) || "이 PC";
// The name of the PC whose settings are open: its folders are the ones to choose from.
export const pcThere = () => called.get(there.pc) || "PC";

// The most that can be entered for a backup, as it was set on the PC whose settings are open.
export const most = () => ({ ...MOST, ...limits.get(there.pc) });

// The names and examples of the PC that a backup is on, or without one of that whose settings are open.
export const systemOf = (job: On = there): System => systems.get(job.pc ?? "") ?? me.system;
export const opens = (job: On = there) => me.opens && !job.pc; // a folder can only be shown on the screen in front of one
export const exe = (name: string, job?: On) => (systemOf(job) === "windows" ? `${name}.exe` : name);
export const forPc = (windows: string, others: string, job?: On) => (systemOf(job) === "windows" ? windows : others);
const ORDER: Level[] = ["view", "edit", "delete", "admin"];
export const may = (level: Level) => ORDER.indexOf(me.level) >= ORDER.indexOf(level);
