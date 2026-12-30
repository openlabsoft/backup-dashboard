import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisksView, KeptView, SpotView } from "@/lib/disks";
import { kindAt } from "@/lib/file-kind";
import { type Place, placesOf } from "@/lib/places";
import { cloudName, fileOf } from "@/lib/steps";
import type { Drive, FileKind, JobView, LogEntry, PcView } from "@/lib/types";
import { ask } from "./ask";
import { at } from "./me";

// The backup files of every card, put together from what is really there (see lib/disks.ts) and from the log, which knows how each was made and what failed.
const AGAIN = 30_000, SOON = 3000; // ms until it is asked again: usually, and while something is still being measured
const DAY = 24 * 60 * 60 * 1000;
export const OLD = 30; // days, then an egg is pale
const FAILS = 12; // of a backup that has no file at all

export type Spot = { id: string; name: string; dir: string; drive?: Pick<Drive, "s3" | "folder">; copy: boolean; file: KeptView; spot: SpotView }; // copy: in a copy store
// One egg. `fails`: how often it failed on that day, one after the other; there is no file then.
export type Egg = { id: string; job: JobView; nth: number; at?: string; durationMs?: number; name: string; main?: string; size?: number | null; kinds: FileKind[]; spots: Spot[]; drill?: KeptView["drill"]; old: boolean; fresh: boolean; fails?: number; why?: string[] };
export type Shelf = { job: JobView; eggs: Egg[]; problem: string }; // eggs: the newest first, with those that failed at their place between them
type Known = { views: Record<string, DisksView>; logs: Record<string, LogEntry[]>; problems: Record<string, string> };

const markOf = (job: JobView) => `${job.log[0]?.at ?? ""} ${job.count} ${job.status === "running"}`;

export function useFiles(list: PcView[], jobs: JobView[]): { shelves: Shelf[]; loaded: boolean; problems: string[]; again: () => void } {
  const [known, setKnown] = useState<Known>({ views: {}, logs: {}, problems: {} });
  const [asked, setAsked] = useState(false);
  const [turn, setTurn] = useState(0);
  const read = useRef(new Map<string, string>()); // which logs are there, and as of when
  const now = useRef({ list, jobs });
  useEffect(() => { now.current = { list, jobs }; });
  const key = `${list.map((p) => `${p.id} ${p.online}`).join()}|${jobs.map((j) => `${j.id} ${markOf(j)} ${j.keep}`).join()}`;
  useEffect(() => {
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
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
            const { log } = await ask<{ log?: LogEntry[] }>(`/api/jobs/${job.id}/log`);
            logs[job.id] = log ?? [];
            marks.set(job.id, mark);
          })]);
          soon ||= !!view.kept?.some((k) => k.bytes === null);
          if (left) return;
          got();
          setKnown((all) => ({ views: { ...all.views, [id]: view }, logs: { ...all.logs, ...logs }, problems: { ...all.problems, [id]: view.kept ? "" : "이 PC의 대시보드 버전이 낮아 백업 파일을 볼 수 없음" } }));
        } catch (e) {
          if (left) return;
          got();
          setKnown((all) => ({ ...all, logs: { ...all.logs, ...logs }, problems: { ...all.problems, [id]: (e as Error).message } }));
        }
      }));
      if (left) return;
      setAsked(true);
      timer = setTimeout(look, soon ? SOON : AGAIN);
    };
    void look();
    return () => { left = true; clearTimeout(timer); };
  }, [key, turn]);
  const shelves = useMemo(() => {
    const byJob = new Map(Object.values(known.views).flatMap((view) => [...Map.groupBy(view.kept ?? [], (k) => k.job)].map(([id, kept]) => [id, { view, kept }] as const)));
    return jobs.filter((job) => !job.draft).map((job) => {
      const view = known.views[job.pc ?? ""];
      return shelfAgain(job, view, byJob.get(job.id)?.kept ?? [], known.logs[job.id] ?? job.log);
    });
  }, [known, jobs]);
  return { shelves, loaded: asked, problems: list.flatMap((p) => (p.online && known.problems[p.id] ? [`${list.length > 1 ? `${p.name}: ` : ""}${known.problems[p.id]}`] : [])), again: useCallback(() => setTurn((n) => n + 1), []) };
}

// While a backup runs the cards are told anew all the time. A shelf stays the very same as long as nothing of it is different, so it is not drawn again either.
const drawn = new WeakMap<LogEntry[], { view?: DisksView; key: string; shelf: Shelf }>();
function shelfAgain(job: JobView, view: DisksView | undefined, kept: KeptView[], log: LogEntry[]): Shelf {
  const key = JSON.stringify([job.pc, job.name, job.type, job.method, job.called, job.lastSuccess, placesOf(job).map((p) => [p.id, p.dest, p.drive?.folder, p.drive?.split, p.drive?.splitGb])]), last = drawn.get(log);
  if (last && last.view === view && last.key === key) return last.shelf;
  const shelf = shelfOf(job, view, kept, log);
  drawn.set(log, { view, key, shelf });
  return shelf;
}

function shelfOf(job: JobView, view: DisksView | undefined, kept: KeptView[], log: LogEntry[]): Shelf {
  const now = Date.now(), card = view?.cards.find((c) => c.id === job.id), places = placesOf(job);
  const placeOf = (id: string) => places.find((p) => p.id === id);
  const spotOf = (file: KeptView): Spot => {
    const place = placeOf(file.place), there = card?.places.find((p) => p.id === file.place), dir = there?.at ?? place?.dest ?? "";
    return { id: file.place, name: place ? job.called?.[file.place] || (place.drive ? cloudName(place.drive) : place.dest) : there?.store ?? dir, dir, drive: place?.drive, copy: !place, file, spot: view!.spots.find((s) => s.id === file.spot)! };
  };
  const order = (file: KeptView) => { const i = places.findIndex((p) => p.id === file.place); return i < 0 ? places.length : i; };
  // Which entry of the log made it: the first one that gave it that name. A later one can name it again when nothing had changed.
  const made = new Map<string, LogEntry>();
  for (const e of log.toReversed()) {
    if (!e.ok || e.gone) continue;
    const main = fileOf(e.message), names = e.names ? Object.entries(e.names) : main ? places.map(({ id }) => [id, main] as const) : [];
    const older = names.map(([id, name]) => made.get(`${id} ${name}`)).find(Boolean) ?? e;
    for (const [id, name] of [...names, ...names.map(([, name]) => ["", name] as const), ...(main ? [["", main] as const] : [])]) if (!made.has(`${id} ${name}`)) made.set(`${id} ${name}`, older);
  }
  const groups = new Map<unknown, KeptView[]>();
  const sync = card?.sync ?? job.method === "sync";
  for (const file of kept) {
    const by = sync && !file.state ? "sync" : made.get(`${placeOf(file.place) ? file.place : ""} ${file.name}`) ?? made.get(` ${file.name}`) ?? `${file.place} ${file.name}`;
    groups.set(by, [...(groups.get(by) ?? []), file]);
  }
  const eggs = [...groups].map(([by, files]): Egg => {
    const entry = typeof by === "string" ? undefined : by as LogEntry, alike = by === "sync";
    // Of a synced one there can be two folders at a place: itself, and what was deleted from the original.
    const own = alike ? [...Map.groupBy(files, (f) => f.place).values()].map((all): KeptView => ({ ...all[0], bytes: all.some((f) => f.bytes === null) ? null : all.reduce((n, f) => n + f.bytes!, 0) })) : files;
    const spots = own.toSorted((a, b) => order(a) - order(b)).map(spotOf), [first] = spots;
    const from: Pick<Place, "id" | "drive">[] = spots.flatMap((s) => placeOf(s.id) ?? []);
    const at = alike ? job.lastSuccess ?? undefined : entry?.at ?? first.file.at, kinds: FileKind[] = alike ? ["sync"] : (from.length ? from : [{ id: "" }]).map((p) => kindAt(job, entry ?? { message: first.file.name }, p));
    return {
      id: `${job.id} ${entry?.at ?? `${first.id} ${first.file.name}`}`, job, nth: 0, at, durationMs: entry?.durationMs, name: first.file.name, main: entry && fileOf(entry.message), size: entry?.size ?? first.file.bytes, kinds: [...new Set(kinds)], spots,
      drill: spots.map((s) => s.file.drill).find(Boolean), old: !!at && !alike && now - Date.parse(at) > OLD * DAY, fresh: false,
    };
  }).sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1));
  eggs.forEach((egg, i) => { egg.nth = i + 1; });
  if (eggs[0]?.at) eggs[0].fresh = now - Date.parse(eggs[0].at) < DAY;

  // Those that failed since the oldest file that is still there. It is tried again and again, so the ones of one day that follow each other are one egg.
  const oldest = eggs.at(-1)?.at, bad: Egg[] = [];
  let last: Egg | undefined;
  for (const e of log) {
    if (oldest && e.at < oldest) break;
    if (e.ok) { last = undefined; continue; }
    if (e.cancelled) continue;
    if (last && new Date(last.at!).toDateString() === new Date(e.at).toDateString()) { last.fails!++; continue; }
    if (!oldest && bad.length === FAILS) break;
    bad.push(last = { id: `${job.id} failed ${e.at}`, job, nth: 0, at: e.at, name: "", kinds: [], spots: [], old: false, fresh: false, fails: 1, why: [e.step && `${e.step}에서 멈춤`, e.message].filter((text): text is string => !!text) });
  }
  return { job, eggs: [...eggs, ...bad].sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1)), problem: card?.places.map((p) => p.problem).find(Boolean) ?? "" };
}
