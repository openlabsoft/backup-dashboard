import { createHash } from "node:crypto";
import type { Keeping, Kept, Rec, Selection } from "./records";
import { diffOf, isGone, kindsOf, newest, visibleDrills } from "./records";
import { readDrills } from "./drill-log";
import { placesOf, titleOf } from "./places";
import { cloudName, fileOf, stepText } from "./steps";
import { addAct, read, readActs, readHistory, update } from "./store";
import type { Job, LogEntry } from "./types";

const HOUR = 60 * 60 * 1000;

function backup(job: Job, e: LogEntry): Rec {
  const places = placesOf(job);
  const facts = e.ok && !e.gone ? places.flatMap((p): [string, string][] => {
    const file = e.names ? e.names[p.id] : fileOf(e.message);
    return file ? [[places.length > 1 || job.called?.[p.id] ? titleOf(job, p.id) : "저장 위치", p.drive ? [cloudName(p.drive), p.drive.folder].filter(Boolean).join(" ") : p.dest]] : [];
  }) : [];
  const file = e.ok ? (e.gone ? "삭제됨" : fileOf(e.message)) : undefined;
  return { id: `${job.id} ${e.at}`, kinds: ["backup"], at: e.at, end: e.ok ? "ok" : e.cancelled ? "off" : "failed", name: job.name, card: true, type: job.type, text: e.message, size: e.size, ms: e.durationMs || undefined, step: e.step && stepText(e), facts: [...(file ? [["백업 파일", file] as [string, string]] : []), ...facts] };
}

// Everything that is still known on this PC, the newest first: what each backup did, also one in the trash, and what was done here.
// The restore drills have a log of their own, which the page asks for itself: /api/drills.
export async function records(): Promise<{ records: Rec[]; keep: Keeping }> {
  const { jobs, trash, records: { years = 0, before, done, hidden = [], hiddenDrills } = {} } = await read();
  const known = [...jobs, ...(trash ?? []).map((t) => t.job)], types = new Map(known.map((job) => [job.id, job.type]));
  const backups = (await Promise.all(known.map(async (job) => {
    // Number equal timestamps from the oldest entry. Appending a log cannot renumber an existing key.
    const seen = new Map<string, number>();
    return (await readHistory(job.id)).reverse().map((e) => {
      const row = backup(job, e), index = seen.get(row.id) ?? 0;
      seen.set(row.id, index + 1);
      if (index) row.id += ` #${index}`;
      return row;
    });
  }))).flat();
  const acts = await readActs() as Kept[];
  const updated = acts.filter((a) => a.kind === "version").map((a) => Date.parse(a.at));
  const others = acts.flatMap((act): Rec[] => {
    const kinds = kindsOf(act), at = Date.parse(act.at);
    // That the button was pressed is told only where nobody knows how it ended.
    if (!kinds.length || (act.text === "버전업 누름" && updated.some((end) => end >= at && end - at < HOUR))) return [];
    const { id, name, job, text, by, tone, facts, size, ms } = act;
    return [{ id, kinds, at: act.at, ...(tone !== "did" && act.kind && { end: tone }), name, card: !!job, type: types.get(job), text, by, facts, size, ms, diff: kinds.includes("settings") ? diffOf(act) : undefined }];
  });
  const removed = new Set(hidden);
  const all = [...backups, ...others].filter((one) => !removed.has(one.id) &&
    (!before || !done || !isGone(one, Date.parse(before), Date.parse(done))));
  return { records: all.sort(newest), keep: { years, before, done, hiddenDrills } };
}

// Only finished records exist in these logs. A running job or a drill marker is never a target.
export async function selection(): Promise<Selection> {
  const [{ records: all, keep }, drills] = await Promise.all([records(), readDrills()]);
  const visible = visibleDrills(drills.map(({ id, at, durationMs }) => ({
    id: `drill ${id}`, at, ms: durationMs, kinds: ["drill"] as Rec["kinds"],
  })), keep);
  const entries = [...all, ...visible].map(({ id, at }) => ({ id, at })).sort(newest);
  if (new Set(entries.map((r) => r.id)).size !== entries.length || entries.some((r) => !Number.isFinite(Date.parse(r.at)))) {
    throw new Error("삭제 대상 확인 불가");
  }
  return { entries, revision: createHash("sha256").update(JSON.stringify(entries)).digest("hex") };
}

export async function howMany() {
  return (await selection()).entries.length;
}

// Each PC removes a suffix of the confirmed order. A timestamp alone would lose ties
// and would also hide a job that started earlier but finished after the confirmation.
export function clearSelection({ revision, keep }: { revision?: unknown; keep?: unknown }) {
  return update(async (data) => {
    const snapshot = await selection();
    if (revision !== snapshot.revision || typeof keep !== "number" || !Number.isSafeInteger(keep) || keep < 0 || keep >= snapshot.entries.length) {
      throw new Error("삭제 대상 확인 불가");
    }
    const removed = snapshot.entries.slice(keep);
    const settings = data.records ??= {};
    const hidden = new Set(settings.hidden), drills = new Set(settings.hiddenDrills);
    for (const { id } of removed) (id.startsWith("drill ") ? drills : hidden).add(id);
    settings.hidden = [...hidden];
    settings.hiddenDrills = [...drills];
    addAct(data, null, `기록 ${removed.length.toLocaleString("ko")}개 지움`, "did", undefined, { clearedHistory: true });
    return { gone: removed.length };
  });
}
