import { pollAfter } from "./poll";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisksView, KeptView, SpotView } from "@/lib/disks";
import { type Form, formAt, type Shape } from "@/lib/file-kind";
import { placesOf } from "@/lib/places";
import { cloudName, fileOf } from "@/lib/steps";
import type { Drive, JobType, JobView, LogEntry, PcView } from "@/lib/types";
import { ask } from "./ask";
import { at } from "./me";
import { virtualView } from "./pretend-disks";
import { OURS } from "./pretend-state";
import { visitors } from "./pretend-stores";

// The backup files of every card, put together from what is really there (see lib/disks.ts) with the log used only to describe files found in storage.
const AGAIN = 30_000, SOON = 3000; // ms until it is asked again: usually, and while something is still being measured
const DAY = 24 * 60 * 60 * 1000;

export type Spot = { form: Form; pc: string; id: string; name: string; dir: string; drive?: Pick<Drive, "s3" | "folder">; copy: boolean; file: KeptView; spot: SpotView }; // copy: in a copy store
export type Egg = { id: string; job: JobView; nth: number; at?: string; durationMs?: number; name: string; main?: string; size?: number | null; shapes: Shape[]; sync: boolean; spots: Spot[]; drill?: KeptView["drill"]; fresh: boolean };
export type Shelf = { job: JobView; eggs: Egg[] }; // newest first
type Known = { views: Record<string, DisksView>; logs: Record<string, LogEntry[]>; problems: Record<string, string> };

const markOf = (job: JobView) => `${job.log[0]?.at ?? ""} ${job.count} ${JSON.stringify(job.counts)} ${job.status === "running"}` + (job.id.startsWith(OURS) ? job.copying?.ended?.at ?? "" : "");

export function useFiles(list: PcView[], jobs: JobView[]): { ships: Set<string>; checked: Map<string, Set<string>>; shelves: Shelf[]; loaded: boolean; problems: string[]; again: () => void } {
  const [known, setKnown] = useState<Known>({ views: {}, logs: {}, problems: {} });
  const [asked, setAsked] = useState(false);
  const [turn, setTurn] = useState(0);
  const read = useRef(new Map<string, string>()); // which logs are there, and as of when
  const now = useRef({ list, jobs });
  useEffect(() => { now.current = { list, jobs }; });
  const key = `${list.map((p) => `${p.id} ${p.online}`).join()}|${jobs.map((j) => `${j.id} ${markOf(j)} ${j.keep}`).join()}`;
  useEffect(() => {
    let left = false, timer: (() => void) | undefined;
    const look = async () => {
      let soon = false;
      const { list, jobs } = now.current;
      await Promise.all(list.filter((p) => p.online).map(async ({ id }) => {
        const mine = jobs.filter((j) => (j.pc ?? "") === id && !j.draft), logs: Known["logs"] = {}, marks = new Map<string, string>();
        const got = () => { for (const [job, mark] of marks) read.current.set(job, mark); };
        try {
          const [view] = await Promise.all([ask<DisksView>(at(id, "/api/disks")), ...mine.map(async (job) => {
            const mark = `${markOf(job)} ${turn}`;
            if (read.current.get(job.id) === mark) return;
            // A missing log must not hide the files found on disk. Retry on the next poll.
            const history = await ask<{ log?: LogEntry[] }>(`/api/jobs/${job.id}/log`).catch(() => null);
            logs[job.id] = history?.log ?? job.log;
            if (!history) return;
            marks.set(job.id, mark);
          })]);
          soon ||= !!view.kept?.some((k) => k.bytes === null);
          if (left) return;
          got();
          setKnown((all) => ({ views: { ...all.views, [id]: view }, logs: { ...all.logs, ...logs }, problems: { ...all.problems, [id]: view.kept ? "" : "이 PC의 대시보드 버전이 낮아 백업 파일을 볼 수 없음" } }));
        } catch (e) {
          if (left) return;
          setKnown((all) => ({ ...all, logs: { ...all.logs, ...logs }, problems: { ...all.problems, [id]: (e as Error).message } }));
        }
      }));
      if (left) return;
      setAsked(true);
      timer = pollAfter(look, soon ? SOON : AGAIN);
    };
    if (document.hidden) timer = pollAfter(look, 0); else void look();
    return () => { left = true; timer?.(); };
  }, [key, turn]);
  const { shelves, problems, checked, ships } = useMemo(() => {
    const checked = new Map<string, Set<string>>(), ships = new Set<string>(); // ships: the PCs that can send files to others and to clouds, and take them
    const guests = new Map<string, Lodger[]>(); // by the backup, wherever that is
    const shelves: Shelf[] = [], problems = new Set<string>();
    const available = new Map<string, Map<string, KeptView[]>>();
    for (const pc of list) {
      if (!pc.online) continue;
      const issue = known.problems[pc.id];
      if (issue) {
        problems.add(list.length > 1 ? `${pc.name}: ${issue}` : issue);
        continue;
      }
      const view = known.views[pc.id];
      if (!view?.kept) continue;
      checked.set(pc.id, new Set(view.checkedDepots));
      if (view.ships) ships.add(pc.id);
      for (const one of visitors(pc.id)) guests.set(one.file.job, [...(guests.get(one.file.job) ?? []), one]);
      for (const file of view.kept) if (file.guest) guests.set(file.job, [...(guests.get(file.job) ?? []), { file, pc: pc.id, spot: view.spots.find((s) => s.id === file.spot)! }]);
      // Failed scans may include a previous inventory. Ignore only those locations.
      const failed = new Map(view.cards.map((card) => [card.id, card.places.filter((place) => place.problem)]));
      const kept = view.kept.filter((file) => !file.guest && !failed.get(file.job)?.some((place) => place.id === file.place));
      available.set(pc.id, Map.groupBy(kept, (file) => file.job));
      for (const card of view.cards) {
        if (!card.trashed) for (const place of failed.get(card.id) ?? []) problems.add(`${card.name}: ${place.problem}`);
      }
    }
    for (const job of jobs) {
      const pc = job.pc ?? "", more = guests.get(job.id) ?? [];
      const alone = !pc && job.id.startsWith(OURS);
      const view = alone ? virtualView(job) : known.views[pc];
      const kept = alone ? view.kept ?? [] : available.get(pc)?.get(job.id) ?? [];
      guests.delete(job.id);
      if (!job.draft && (kept.length || more.length)) shelves.push(shelfAgain(job, view, kept, known.logs[job.id] ?? job.log, more));
    }
    // Of a backup that this page does not know: it is on a PC that is looked after from elsewhere, or was deleted.
    for (const [id, more] of guests) { const [{ file, pc }] = more, job = stranger(id, file.guest!, pc); shelves.push(shelfAgain(job, undefined, [], job.log, more)); }
    return { shelves, problems: [...problems], checked, ships };
  }, [known, jobs, list]);
  return { shelves, checked, ships, loaded: asked, problems, again: useCallback(() => setTurn((n) => n + 1), []) };
}

// A file that came from another PC, or lies in a cloud, and where it is now.
type Lodger = { file: KeptView; pc: string; spot: SpotView };
const strangers = new Map<string, JobView>();
function stranger(id: string, { name, type, pc: home }: { name: string; type: JobType; pc: string }, pc: string): JobView {
  const key = `${pc} ${id}`, now = strangers.get(key) ?? { id, pc: pc || undefined, type, name: home ? `${name} (${home})` : name, source: "", address: "", program: "", dest: "", days: 0, keep: 0, enabled: false, status: "off", detail: "", calm: null, next: null, lastSuccess: null, count: null, size: null, durationMs: null, progress: null, trying: false, trial: null, stopped: null, laps: null, cancel: null, saved: null, log: [] } satisfies JobView;
  strangers.set(key, now);
  return now;
}

// While a backup runs the cards are told anew all the time. A shelf stays the very same as long as nothing of it is different, so it is not drawn again either.
const drawn = new WeakMap<LogEntry[], { view?: DisksView; key: string; shelf: Shelf }>();
function shelfAgain(job: JobView, view: DisksView | undefined, kept: KeptView[], log: LogEntry[], more: Lodger[]): Shelf {
  const key = JSON.stringify([job.id, job.pc, job.name, job.type, job.method, job.called, job.lastSuccess, placesOf(job).map((p) => [p.id, p.dest, p.drive?.folder, p.drive?.split, p.drive?.splitGb]), more]), last = drawn.get(log);
  if (last && last.view === view && last.key === key) return last.shelf;
  const shelf = shelfOf(job, view, kept, log, more);
  drawn.set(log, { view, key, shelf });
  return shelf;
}

// Only the selected card needs an inventory. Use the same verified files and move restrictions as the file tab.
export async function cardFile(job: JobView, entry: LogEntry) {
  const view = job.id.startsWith(OURS) ? virtualView(job) : await ask<DisksView>(at(job.pc, "/api/disks"));
  if (!view.kept) throw new Error("이 PC의 대시보드 버전이 낮아 백업 파일을 볼 수 없음");
  const failed = view.cards.find((card) => card.id === job.id)?.places.filter((place) => place.problem) ?? [];
  const files = view.kept.filter((file) => !file.guest && file.job === job.id && !failed.some((place) => place.id === file.place));
  const egg = shelfOf(job, view, files, [entry], []).eggs.find((one) => one.main === fileOf(entry.message) && one.spots.some((spot) => !spot.copy));
  if (!egg && failed.length) throw new Error(failed[0].problem);
  return egg;
}

function shelfOf(job: JobView, view: DisksView | undefined, own: KeptView[], log: LogEntry[], more: Lodger[]): Shelf {
  const now = Date.now(), card = view?.cards.find((c) => c.id === job.id), places = placesOf(job);
  const sync = card?.sync ?? job.method === "sync";
  const placeOf = (id: string) => places.find((p) => p.id === id);
  const lodgers = new Map(more.map((one) => [one.file, one])), kept = [...own, ...lodgers.keys()];
  const spotOf = (file: KeptView, entry?: LogEntry): Spot => {
    const { guest } = file, lodger = lodgers.get(file);
    if (guest && lodger) return { pc: lodger.pc, id: file.place, name: guest.title, dir: guest.dir, drive: guest.drive as Spot["drive"], copy: true, file, form: file.parts ? { shape: "split", parts: file.parts } : formAt(job, { message: file.name }, { id: "" }, { copy: true }), spot: lodger.spot };
    const place = placeOf(file.place), there = card?.places.find((p) => p.id === file.place), dir = there?.at ?? place?.dest ?? "";
    return { pc: job.pc ?? "", id: file.place, name: place ? job.called?.[file.place] || (place.drive ? cloudName(place.drive) : place.dest) : there?.store ?? dir, dir, drive: place?.drive, copy: !place, file, form: formAt(job, { ...(entry ?? {}), message: place && entry ? entry.message : file.name, ...(sync && !file.state && { kinds: { [file.place]: "sync" as const } }) }, place ?? { id: "" }, { parts: file.parts, copy: !place && !(sync && !file.state) }), spot: view!.spots.find((s) => s.id === file.spot)! };
  };
  const order = (file: KeptView) => { const i = places.findIndex((p) => p.id === file.place); return i < 0 ? places.length : i; };
  // Which entry of the log made it: the first one that gave it that name. A later one can name it again when nothing had changed.
  const made = new Map<string, LogEntry>();
  const removed = new Map<string, string>(); // Copies of one deleted original still count as one backup.
  for (const e of log.toReversed()) {
    if (!e.ok) continue;
    const main = fileOf(e.message), names = e.names ? Object.entries(e.names) : main ? places.map(({ id }) => [id, main] as const) : [];
    if (e.gone) {
      const key = `removed ${e.at} ${main ?? e.message}`;
      if (main) removed.set(main, key);
      for (const [, name] of names) removed.set(name, key);
      continue;
    }
    const older = names.map(([id, name]) => made.get(`${id} ${name}`)).find(Boolean) ?? e;
    for (const [id, name] of [...names, ...names.map(([, name]) => ["", name] as const), ...(main ? [["", main] as const] : [])]) if (!made.has(`${id} ${name}`)) made.set(`${id} ${name}`, older);
  }
  const groups = new Map<unknown, KeptView[]>();
  for (const file of kept) {
    const original = placeOf(file.place);
    const by = sync && !file.state ? "sync" : made.get(`${original ? file.place : ""} ${file.name}`) ?? made.get(` ${file.name}`)
      ?? (!original ? removed.get(file.name) : undefined) ?? (file.guest ? `guest ${file.name}` : `${file.place} ${file.name}`);
    groups.set(by, [...(groups.get(by) ?? []), file]);
  }
  const eggs = [...groups].map(([by, files]): Egg => {
    const entry = typeof by === "string" ? undefined : by as LogEntry, alike = by === "sync";
    // Of a synced one there can be two folders at a place: itself, and what was deleted from the original.
    const mine = alike ? [...Map.groupBy(files, (f) => f.place).values()].map((all): KeptView => ({ ...all[0], bytes: all.some((f) => f.bytes === null) ? null : all.reduce((n, f) => n + f.bytes!, 0) })) : files;
    const spots = mine.toSorted((a, b) => order(a) - order(b)).map((file) => spotOf(file, entry)), [first] = spots;
    const originals = spots.some((s) => !s.copy) ? spots.filter((s) => !s.copy) : spots;
    const at = alike ? job.lastSuccess ?? undefined : entry?.at ?? first.file.at;
    return {
      id: `${job.id} ${entry?.at ?? `${first.id} ${first.file.name}`}`, job, nth: 0, at, durationMs: entry?.durationMs, name: first.file.name, main: entry && fileOf(entry.message), size: entry?.size ?? first.file.bytes, shapes: [...new Set(originals.map((s) => s.form.shape))], sync: alike, spots,
      drill: spots.map((s) => s.file.drill).find(Boolean), fresh: false,
    };
  }).sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1));
  eggs.forEach((egg, i) => { egg.nth = i + 1; });
  if (eggs[0]?.at) eggs[0].fresh = now - Date.parse(eggs[0].at) < DAY;

  return { job, eggs };
}
