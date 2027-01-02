import { type Form, formAt, type Shape } from "./file-kind";
import type { KeptView, SpotView } from "./disk-view";
import { placesOf, STORE_PLACE } from "./places";
import type { Made, Shelf as File } from "./shelves";
import { cloudName, fileOf } from "./steps";
import type { Drive, JobType, JobView, LogEntry, PcView } from "./types";
import { HERE, OURS } from "./virtual-id";
import { permanentName } from "./words";

// The backup files of every card, put together from what is really there (see disk-view.ts) with the log used only to describe files found in storage. The program does it for the page of the files, see file-pages.ts, and the page for a single card.
const DAY = 24 * 60 * 60 * 1000;

export type Spot = { form: Form; pc: string; id: string; name: string; dir: string; drive?: Pick<Drive, "s3" | "folder">; copy: boolean; file: KeptView; spot: SpotView }; // copy: in a copy store
export type Egg = { id: string; job: JobView; nth: number; at?: string; durationMs?: number; name: string; main?: string; size?: number | null; shapes: Shape[]; sync: boolean; spots: Spot[]; also?: Spot[]; drill?: KeptView["drill"]; fresh: boolean };
// also: where else the same backup lies, when `spots` are only those of one side.
export type Side = "main" | "copies"; // where a backup was saved, or the copy stores
export type Shelf = { job: JobView; eggs: Egg[] }; // newest first
// What one PC has. Another object when any of it is different.
export type Files = { rev: string; files: File[]; spots: Map<string, SpotView>; problems: string[]; ships: boolean; checked: string[]; whole: boolean; soon?: true }; // soon: a cloud has not answered yet, or something is still being measured
// on: where a copy of a virtual card lies, told by HERE.
type Placed = File & { on?: string };
export type Known = { by: Map<string, Files>; wrong: Map<string, string>; made: Map<string, Made & { as: string }> }; // made: of the files that lie on another PC than their backup, by the card and the name; as: of which state of the card

export const markOf = (job: JobView) => `${job.log[0]?.at ?? ""} ${job.count} ${JSON.stringify(job.counts)} ${job.status === "running"}` + (job.id.startsWith(OURS) ? (job as { copies?: number }).copies ?? "" : "");
export const madeKey = (job: string, name: string) => JSON.stringify([job, name]);
const pick = ({ key, entry }: Made): Made => ({ key, entry });

// A file that came from another PC, or lies in a cloud, and where it is now.
export type Lodger = { file: KeptView; pc: string; spot: SpotView };
export function stranger(id: string, { name, type, pc: home }: { name: string; type: JobType; pc: string }, pc: string): JobView {
  return { id, pc: pc || undefined, type, name: home ? `${name} (${home})` : name, source: "", address: "", program: "", dest: "", days: 0, keep: 0, enabled: false, status: "off", detail: "", calm: null, next: null, lastSuccess: null, count: null, size: null, durationMs: null, progress: null, trying: false, trial: null, stopped: null, laps: null, cancel: null, saved: null, log: [] } satisfies JobView;
}

type All = { shelves: Shelf[]; problems: string[]; checked: Map<string, Set<string>>; ships: Set<string> }; // checked: the stores of each PC that could be read; ships: the PCs that can send files to others and to clouds, and take them
export class Shelves {
  // While a backup runs the cards are told anew all the time. A shelf stays the very same as long as nothing of it is different.
  private drawn = new Map<string, { its?: Files; key: string; shelf: Shelf }>();
  private strangers = new Map<string, JobView>();

  of(list: PcView[], jobs: JobView[], known: Known): All {
    const checked = new Map<string, Set<string>>(), ships = new Set<string>();
    const guests = new Map<string, Lodger[]>(); // by the backup, wherever that is
    const lodge = (job: string, one: Lodger) => { const its = guests.get(job); if (its) its.push(one); else guests.set(job, [one]); };
    const shelves: Shelf[] = [], problems = new Set<string>(), before = this.drawn;
    this.drawn = new Map();
    const own = new Map<string, Map<string, File[]>>();
    for (const pc of list) {
      if (!pc.online) continue;
      const issue = known.wrong.get(pc.id);
      if (issue) {
        problems.add(list.length > 1 ? `${pc.name}: ${issue}` : issue);
        continue;
      }
      const its = known.by.get(pc.id);
      if (!its) continue;
      checked.set(pc.id, new Set(its.checked));
      if (its.ships) ships.add(pc.id);
      for (const file of its.files) if (file.guest) lodge(file.job, { file, pc: pc.id, spot: its.spots.get(file.spot)! });
      own.set(pc.id, Map.groupBy(its.files.filter((file) => !file.guest), (file) => file.job));
      for (const text of its.problems) problems.add(text);
    }
    const online = new Set(list.filter((pc) => pc.online).map((pc) => pc.id)), here = jobs.some((job) => job.id.startsWith(OURS)) ? known.by.get(HERE) : undefined;
    for (const file of (here?.files ?? []) as Placed[]) if (file.guest && online.has(file.on!)) lodge(file.job, { file, pc: file.on!, spot: here!.spots.get(file.spot)! });
    const lone = Map.groupBy((here?.files ?? []).filter((file) => !file.guest), (file) => file.job);
    for (const job of jobs) {
      const pc = job.pc ?? "", more = guests.get(job.id) ?? [];
      const alone = !pc && job.id.startsWith(OURS);
      const its = alone ? here : known.by.get(pc);
      const files = alone ? lone.get(job.id) ?? [] : own.get(pc)?.get(job.id) ?? [];
      guests.delete(job.id);
      if (!job.draft && (files.length || more.length)) shelves.push(this.again(before, job, its, files, more, known.made));
    }
    // Of a backup that this page does not know: it is on a PC that is looked after from elsewhere, or was deleted.
    for (const [id, more] of guests) {
      const [{ file, pc }] = more, key = `${pc} ${id}`, job = this.strangers.get(key) ?? stranger(id, file.guest!, pc);
      this.strangers.set(key, job);
      shelves.push(this.again(before, job, undefined, [], more, known.made));
    }
    return { shelves, problems: [...problems], checked, ships };
  }

  private again(before: typeof this.drawn, job: JobView, its: Files | undefined, files: File[], more: Lodger[], made: Known["made"]): Shelf {
    const told = more.map((one) => ({ ...one, ...pick(made.get(madeKey(job.id, one.file.name)) ?? { key: `guest ${one.file.name}` }) }));
    const id = `${job.pc ?? ""} ${job.id}`, key = JSON.stringify([job.name, job.type, job.method, job.called, job.stores?.map((s) => [s.id, s.name]), job.lastSuccess, placesOf(job).map((p) => [p.id, p.dest, p.drive?.folder, p.drive?.split, p.drive?.splitGb]), told]), last = before.get(id);
    const now = last && last.its === its && last.key === key ? last : { its, key, shelf: shelfOf(job, its?.spots, files, told) };
    this.drawn.set(id, now);
    return now.shelf;
  }
}

export function shelfOf(job: JobView, disks: Map<string, SpotView> | undefined, own: File[], more: (Lodger & Made)[]): Shelf {
  const now = Date.now(), places = placesOf(job), sync = job.method === "sync";
  const placeOf = (id: string) => places.find((p) => p.id === id);
  const lodgers = new Map(more.map((one) => [one.file, one])), kept = [...own, ...lodgers.keys()] as File[];
  const spotOf = (file: File, entry?: LogEntry): Spot => {
    const { guest } = file, lodger = lodgers.get(file);
    if (guest && lodger) return { pc: lodger.pc, id: file.place, name: guest.title, dir: guest.dir, drive: guest.drive as Spot["drive"], copy: true, file, form: file.parts ? { shape: "split", parts: file.parts } : formAt(job, { message: file.name }, { id: "" }, { copy: true }), spot: lodger.spot };
    const place = placeOf(file.place), dir = file.dir ?? place?.dest ?? "";
    const index = !place && job.stores ? job.stores.findIndex((s) => !s.depot && file.place.startsWith(`${STORE_PLACE}${s.id} `)) : -1;
    const store = index < 0 ? file.store ?? dir : permanentName(job.stores![index].name) || `영구 저장소 ${index + 1}`;
    return { pc: job.pc ?? "", id: file.place, name: place ? job.called?.[file.place] || (place.drive ? cloudName(place.drive) : dir) : store, dir, drive: place?.drive && place.depot?.previous?.length && dir ? { ...place.drive, folder: dir } : place?.drive, copy: !place, file, form: formAt(job, { ...(entry ?? {}), message: place && entry ? entry.message : file.name, ...(sync && !file.state && { kinds: { [file.place]: "sync" as const } }) }, place ?? { id: "" }, { parts: file.parts, copy: !place && !(sync && !file.state) }), spot: disks!.get(file.spot)! };
  };
  const order = (file: KeptView) => { const i = places.findIndex((p) => p.id === file.place); return i < 0 ? places.length : i; };
  const groups = Map.groupBy(kept, (file) => file.key ?? lodgers.get(file)!.key);
  const eggs = [...groups].map(([by, files]): Egg => {
    const entry = files.map((file) => file.entry ?? lodgers.get(file)?.entry).find(Boolean), alike = by === "sync";
    // Of a synced one there can be two folders at a place: itself, and what was deleted from the original.
    const mine = alike ? [...Map.groupBy(files, (f) => f.place).values()].map((all): File => ({ ...all[0], bytes: all.some((f) => f.bytes === null) ? null : all.reduce((n, f) => n + f.bytes!, 0) })) : files;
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

// As on the card, files of one backup share the marks of its surviving places.
export function recentLook(files: Omit<Egg, "job">[]) {
  const spots = files.flatMap(file => file.spots);
  const originals = spots.filter(s => !s.copy);
  return { spots, shapes: [...new Set((originals.length ? originals : spots).map(s => s.form.shape))] };
}

export function eggsAt(eggs: Egg[], at: string) {
  return eggs.filter(e => e.at === at).flatMap(separate).map(({ job, ...file }) => ({
    ...file, spots: file.spots.map(s => ({ ...s, pc: s.pc || job.pc || "" })),
  }));
}

// Only what lies on one side. The number stays that of the backup.
export function cut(egg: Egg, side: Side): Egg {
  const copies = side === "copies", spots = egg.spots.filter((s) => s.copy === copies), also = egg.spots.filter((s) => s.copy !== copies);
  if (!copies && !also.length) return egg;
  const { file } = spots[0];
  return { ...egg, id: copies ? `copies ${egg.id}` : egg.id, spots, also, name: file.name, size: copies ? file.bytes : egg.size, drill: spots.map((s) => s.file.drill).find(Boolean), shapes: [...new Set(spots.map((s) => s.form.shape))] };
}

// What tells one file from all others: its card, the PC, the store and the way to it there. A name or a date alone never does.
export const fileId = (job: string, { pc, id, dir, file }: Spot) => JSON.stringify([job, pc, id, dir, file.name]);
// Every file by itself, with the date and the number of its backup. also: the other files of that backup.
export const separate = (egg: Egg): Egg[] => egg.spots.map((spot) => ({ ...egg, id: fileId(egg.job.id, spot), spots: [spot], also: [...egg.spots.filter((s) => s !== spot), ...egg.also ?? []], name: spot.file.name, size: spot.file.bytes, drill: spot.file.drill, shapes: [spot.form.shape] }));
