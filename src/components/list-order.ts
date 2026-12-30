import type { JobView } from "@/lib/types";
import { TYPE_NAME } from "./kinds";
import { trouble } from "./trouble";

// Which backup cards of the list are looked for, and the order they stand in.
export type Only = "all" | "failed" | "busy" | "unset" | "off";
export type Order = "urgent" | "name" | "next" | "size";
export const ONLY: [Only, string][] = [["all", "전체"], ["failed", "실패"], ["busy", "백업 중"], ["unset", "설정 필요"], ["off", "자동 꺼짐"]];
export const ORDERS: [Order, string][] = [["urgent", "급한 것 먼저"], ["name", "이름"], ["next", "다음 백업"], ["size", "용량"]];

const isBusy = (job: JobView) => job.status === "running" || job.status === "queued";
// `bad`: the test of its settings found something wrong.
export const isA = (job: JobView, only: Only, bad: boolean) =>
  only === "all" || (only === "busy" ? isBusy(job) : only === "off" ? !job.enabled : !isBusy(job) && (only === "failed" ? !!trouble(job) : !!job.draft || !!job.wrong?.length || bad));

// Every word that was typed is in its name, its kind or the name of its PC.
export function finds(job: JobView, typed: string, pc: string) {
  const all = `${job.name} ${TYPE_NAME[job.type]} ${job.type} ${pc}`.normalize("NFC").toLowerCase();
  return typed.normalize("NFC").toLowerCase().split(/\s+/).every((word) => all.includes(word));
}

const rank = (job: JobView, bad: boolean) => { const at = (["failed", "unset", "busy", "off"] as const).findIndex((only) => isA(job, only, bad)); return at < 0 ? 2.5 : at; }; // all that went well stand before those that are switched off
const last = (at: string | null) => (at ? Date.parse(at) : Infinity);
export function sorted(jobs: JobView[], order: Order, bad: (id: string) => boolean): JobView[] {
  const by: Record<Order, (a: JobView, b: JobView) => number> = {
    urgent: (a, b) => rank(a, bad(a.id)) - rank(b, bad(b.id)),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
    next: (a, b) => { const x = last(a.enabled ? a.next : null), y = last(b.enabled ? b.next : null); return x === y ? 0 : x - y; },
    size: (a, b) => (b.size ?? -1) - (a.size ?? -1),
  };
  return [...jobs].sort(by[order]);
}
