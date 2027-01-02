import { createHash } from "node:crypto";
import type { Keeping, Kept, Rec, Selection } from "./records";
import { diffOf, drillRec, isGone, type Kind, kindsOf, maxOf, newest, visibleDrills } from "./records";
import { drillsMark, readDrills } from "./drill-log";
import { remembered } from "./lines";
import { pageById } from "./pages";
import { countRecords, findRecords, type Wanted } from "./record-pages";
import { isMany, placesOf, titleOf } from "./places";
import { cloudName, fileOf, stepText } from "./steps";
import { sayer } from "./say";
import { addAct, forgetRecords, historyMark, read, readActs, readHistory, update } from "./store";
import type { DrillRecord, Job, JobType, LogEntry } from "./types";

// The newest first, as newest() has it. The time of each is worked out once: there can be tens of thousands.
function inOrder<T extends { id: string; at: string }>(list: T[]): T[] {
  return list.map((one) => ({ one, at: Date.parse(one.at) })).sort((a, b) => b.at - a.at || newest(a.one, b.one)).map(({ one }) => one);
}

const HOUR = 60 * 60 * 1000;

function backup(job: Job, e: LogEntry): Rec {
  const places = placesOf(job);
  const facts = e.ok && !e.gone ? places.flatMap((p): [string, string][] => {
    const file = e.names ? e.names[p.id] : job.placeId ? undefined : fileOf(e.message);
    return file ? [[isMany(job) || p.aside || job.called?.[p.id] ? titleOf(job, p.id) : "저장 위치", p.drive ? [cloudName(p.drive), p.drive.folder].filter(Boolean).join(" ") : p.dest]] : [];
  }) : [];
  const file = e.ok ? (e.gone ? "삭제됨" : fileOf(e.message)) : undefined;
  return { id: `${job.id} ${e.at}`, kinds: ["backup"], at: e.at, end: e.ok ? "ok" : e.cancelled ? "off" : "failed", name: job.name, card: true, type: job.type, text: e.message, size: e.size, ms: e.durationMs || undefined, step: e.step && stepText(e), facts: [...(file ? [["백업 파일", file] as [string, string]] : []), ...facts] };
}

// One record as it is known, before it is put into words: there can be hundreds of thousands, of which only a few are shown. ms: how long it took.
export type Raw = { id: string; at: string; kinds: Kind[]; ms?: number } & ({ job: Job; entry: LogEntry } | { act: Kept; type?: JobType } | { drill: DrillRecord });

export function recOf(raw: Raw, bytes: (n: number) => string): Rec {
  if ("entry" in raw) return { ...backup(raw.job, raw.entry), id: raw.id };
  if ("drill" in raw) return drillRec(raw.drill, bytes);
  const { act, type, kinds } = raw, { id, name, job, text, by, tone, facts, size, ms } = act;
  return { id, kinds, at: act.at, ...(tone !== "did" && act.kind && { end: tone }), name, card: !!job, type, text, by, facts, size, ms, diff: kinds.includes("settings") ? diffOf(act) : undefined };
}

const BACKUP: Kind[] = ["backup"], DRILL: Kind[] = ["drill"];
// Everything that is still known on this PC, the newest first: what each backup did, also one in the trash, what was done here, and the restore drills.
// No more than are wanted. over: when the oldest of these was, if there are more.
async function known(): Promise<{ all: Raw[]; over?: string; keep: Keeping; mark: string; revision: () => string }> {
  const data = await read(), { jobs, trash, records: { years = 0, before, done, hidden = [], hiddenDrills } = {} } = data, max = maxOf(data.records);
  const cards = [...jobs, ...(trash ?? []).map((t) => t.job)];
  const mark = createHash("sha256").update(JSON.stringify([data.records, cards, await historyMark(cards.map((job) => job.id)), await drillsMark()])).digest("base64");
  return remembered("records", mark, async () => {
    const types = new Map(cards.map((job) => [job.id, job.type]));
    const backups = (await Promise.all(cards.map(async (job) => {
      // Number equal timestamps from the oldest entry. Appending a log cannot renumber an existing key.
      const seen = new Map<string, number>();
      return (await readHistory(job.id)).reverse().map((entry): Raw => {
        const id = `${job.id} ${entry.at}`, index = seen.get(id) ?? 0;
        seen.set(id, index + 1);
        return { id: index ? `${id} #${index}` : id, at: entry.at, kinds: BACKUP, ms: entry.durationMs || undefined, job, entry };
      });
    }))).flat();
    const acts = await readActs() as Kept[];
    const updated = acts.filter((a) => a.kind === "version").map((a) => Date.parse(a.at));
    const others = acts.flatMap((act): Raw[] => {
      const kinds = kindsOf(act), at = Date.parse(act.at);
      // That the button was pressed is told only where nobody knows how it ended.
      if (!kinds.length || (act.text === "버전업 누름" && updated.some((end) => end >= at && end - at < HOUR))) return [];
      return [{ id: act.id, at: act.at, kinds, ms: act.ms, act, type: types.get(act.job) }];
    });
    const removed = new Set(hidden);
    const told = [...backups, ...others].filter((one) => !removed.has(one.id) &&
      (!before || !done || !isGone(one, Date.parse(before), Date.parse(done))));
    const keep = { years, max, before, done, hiddenDrills };
    const drills = visibleDrills((await readDrills()).map((drill): Raw => ({ id: `drill ${drill.id}`, at: drill.at, kinds: DRILL, ms: drill.durationMs, drill })), keep);
    const all = inOrder([...told, ...drills]), over = max && all.length > max ? all[max - 1].at : undefined;
    if (over) all.length = max;
    let revision = "";
    return { all, over, keep, mark, revision: () => (revision ||= createHash("sha256").update(JSON.stringify(all.map(({ id, at }) => ({ id, at })))).digest("hex")) };
  });
}

// All at once, as a page of an older version asks for it: the restore drills have a log of their own there, /api/drills.
export async function records(): Promise<{ records: Rec[]; keep: Keeping }> {
  const { all, keep } = await known();
  return { records: all.flatMap((raw) => ("drill" in raw ? [] : [recOf(raw, String)])), keep };
}

// Only finished records exist in these logs. A running job or a drill marker is never a target.
export async function selection(): Promise<Selection> {
  const { all, revision } = await known();
  const entries = all.map(({ id, at }) => ({ id, at }));
  if (new Set(entries.map((r) => r.id)).size !== entries.length || entries.some((r) => !Number.isFinite(Date.parse(r.at)))) {
    throw new Error("삭제 대상 확인 불가");
  }
  return { entries, revision: revision() };
}

// ---- As many as one answer holds. What is looked for is looked for in all of them.

export async function recordPage(wanted: Wanted, after?: string) {
  const { all, keep, mark } = await known(), say = await sayer(wanted.lang, wanted.zone);
  return { ...findRecords(all, (raw) => recOf(raw, say.bytes), wanted, say, after), keep, mark };
}

// The names of the cards there are records of.
export async function recordCards(after?: string) {
  const { all } = await known(), names = new Set<string>();
  for (const raw of all) {
    const [type, name] = "entry" in raw ? [raw.job.type, raw.job.name] : "drill" in raw ? [raw.drill.type, raw.drill.name] : [raw.type, raw.act.name];
    if (type) names.add(name);
  }
  return pageById([...names], (name) => name, after);
}

// revision: of what was counted, for clearSelection().
export async function recordCounts(from: number[], old: number[]) {
  const { all, revision } = await known();
  return { ...countRecords(all, from, old), revision: revision() };
}

// The oldest ones go when there are more than wanted. Never a backup file: see forgetRecords.
export async function forgetOldest() {
  const { over } = await known();
  if (over) await forgetRecords(Date.parse(over), false);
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
