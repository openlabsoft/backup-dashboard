import { storeAt } from "./lying";
import { placesOf, titleOf } from "./places";
import { cloudName } from "./steps";
import type { JobView, Sits } from "./types";
import { permanentName } from "./words";

// How safe the backups of a card are: told by where its files really lie, never by its settings alone.
export type Lies = { title: string; at?: string; cloud?: boolean; sits?: Sits }; // one store with at least one good file; at: of its newest
export type Kind = "disk" | "pc" | "cloud";
export type Row = { state: "yes" | "no" | "unknown"; at: Lies[] };
export type Level = "safe" | "fair" | "danger" | "unknown";
export type Safety = { level: Level; rows: Record<Kind, Row>; files: boolean };

// Of what a store holds only what can be restored counts.
export const isGood = ({ state, drill, lost }: { state?: string; drill?: string; lost?: boolean }) => state !== "other" && drill !== "failed" && !lost;

export const newestGood = <T extends { spots: { file: { state?: string; drill?: string; lost?: boolean } }[] }>(eggs: T[]) => eggs.find((egg) => isGood(egg.spots[0].file));

// What the PC of a card knows by itself. good: the newest good file in one of its lines, see lying.ts.
export function liesOf(job: JobView, good: (line: string) => { at?: string } | undefined): { found: Lies[]; gaps: Kind[] } {
  const found: Lies[] = [], gaps = new Set<Kind>();
  const add = (id: string, title: string, cloud: boolean, away: boolean) => {
    const sits = job.sits?.[id], its = good(id);
    if (its) return void found.push({ title, at: its.at, ...(cloud ? { cloud } : { sits }) });
    if (!away) return;
    if (cloud) gaps.add("cloud");
    else if (sits !== "same") { gaps.add("disk"); if (sits !== "other") gaps.add("pc"); }
  };
  for (const { id, drive } of placesOf(job)) add(id, drive ? job.called?.[id] || cloudName(drive) : titleOf(job, id), !!drive, !!job.placeIssues?.some((one) => one.id === id));
  (job.stores ?? []).forEach((one, i) => add(storeAt(one.id), permanentName(one.name) || one.depot?.name || `영구 저장소 ${i + 1}`, false, false));
  for (const one of job.cloudStores ?? []) add(storeAt(one.id), one.title, true, !!one.lacks && one.lacks !== "설정 필요");
  return { found, gaps: [...gaps] };
}

// gaps: where something may lie that could not be looked at now.
export function safetyOf(found: Lies[], gaps: Iterable<Kind> = []): Safety {
  const missing = new Set(gaps);
  // An older version does not tell where a folder is.
  for (const one of found) if (!one.cloud && (!one.sits || one.sits === "unknown")) { missing.add("disk"); if (!one.sits) missing.add("pc"); }
  const row = (kind: Kind, has: (one: Lies) => boolean): Row => { const at = found.filter(has); return { state: at.length ? "yes" : missing.has(kind) ? "unknown" : "no", at }; };
  const rows = { disk: row("disk", (one) => !one.cloud && (one.sits === "other" || one.sits === "away")), pc: row("pc", (one) => !one.cloud && one.sits === "away"), cloud: row("cloud", (one) => !!one.cloud) };
  const level = rows.pc.at.length || rows.cloud.at.length ? "safe" : rows.disk.at.length ? "fair" : missing.size ? "unknown" : "danger";
  return { level, rows, files: found.length > 0 };
}
