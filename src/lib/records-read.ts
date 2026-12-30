import type { Keeping, Kept, Rec } from "./records";
import { diffOf, isGone, kindsOf } from "./records";
import { readDrills } from "./drill-log";
import { placesOf, titleOf } from "./places";
import { cloudName, fileOf, stepText } from "./steps";
import { read, readActs, readHistory } from "./store";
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
  const { jobs, trash, records: { years = 0, before, done } = {} } = await read();
  const known = [...jobs, ...(trash ?? []).map((t) => t.job)], types = new Map(known.map((job) => [job.id, job.type]));
  const backups = (await Promise.all(known.map(async (job) => (await readHistory(job.id)).map((e) => backup(job, e))))).flat();
  const acts = await readActs() as Kept[];
  const updated = acts.filter((a) => a.kind === "version").map((a) => Date.parse(a.at));
  const others = acts.flatMap((act): Rec[] => {
    const kinds = kindsOf(act), at = Date.parse(act.at);
    // That the button was pressed is told only where nobody knows how it ended.
    if (!kinds.length || (act.text === "버전업 누름" && updated.some((end) => end >= at && end - at < HOUR))) return [];
    const { id, name, job, text, by, tone, facts, size, ms } = act;
    return [{ id, kinds, at: act.at, ...(tone !== "did" && act.kind && { end: tone }), name, card: !!job, type: types.get(job), text, by, facts, size, ms, diff: kinds.includes("settings") ? diffOf(act) : undefined }];
  });
  const all = [...backups, ...others].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { records: before && done ? all.filter((one) => !isGone(one, Date.parse(before), Date.parse(done))) : all, keep: { years, before, done } };
}

// How many the page lists, the drills too.
export async function howMany() {
  const { records: all, keep: { before, done } } = await records(), drills = await readDrills();
  return all.length + drills.filter(({ at, durationMs }) => !before || !done || !isGone({ at, ms: durationMs, kinds: ["drill"] }, Date.parse(before), Date.parse(done))).length;
}
