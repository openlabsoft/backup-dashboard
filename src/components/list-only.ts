import type { JobView } from "@/lib/types";
import { TYPE_NAME } from "./kinds";
import { trouble } from "./trouble";

// Which backup cards of the list are looked for.
export type Only = "all" | "failed" | "busy" | "unset" | "off";
export const ONLY: [Only, string][] = [["all", "전체"], ["failed", "실패"], ["busy", "백업 중"], ["unset", "설정 필요"], ["off", "자동 꺼짐"]];

const isBusy = (job: JobView) => job.status === "running" || job.status === "queued";
// `bad`: the test of its settings found something wrong.
export const isA = (job: JobView, only: Only, bad: boolean) =>
  only === "all" || (only === "busy" ? isBusy(job) : only === "off" ? !job.enabled : !isBusy(job) && (only === "failed" ? !!trouble(job) : !!job.draft || !!job.wrong?.length || bad));

// Every word that was typed is in its name, its kind or the name of its PC.
export function finds(job: JobView, typed: string, pc: string) {
  const all = `${job.name} ${TYPE_NAME[job.type]} ${job.type} ${pc}`.normalize("NFC").toLowerCase();
  return typed.normalize("NFC").toLowerCase().split(/\s+/).every((word) => all.includes(word));
}
