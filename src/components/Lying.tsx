import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Lying, storeAt, WHOLE } from "@/lib/lying";
import { cloudName } from "@/lib/steps";
import { placesOf } from "@/lib/places";
import type { JobView } from "@/lib/types";
import { permanentName } from "@/lib/words";
import { ExploreStore } from "./Explore";
import EggBubble, { type MenuAt } from "./EggMenu";
import { lockOf } from "./lines-of";
import { may } from "./me";
import Carry, { type Way } from "./Carry";
import EggFlow from "./EggFlow";
import { CardEgg, fitting, LARGE, showAll, useRoom, words } from "./Eggs";
import styles from "./Eggs.module.css";
import { sumText } from "./egg-log";
import { Locks } from "./EggMark";
import type { Egg } from "./files-of";
import { TimelineDetails } from "./Files";

import Mark from "./Mark";
import CloudAccount from "./CloudAccount";
import { storeAccount } from "./accounts";
import PageNumbers from "./PageNumbers";
import { paged, query } from "./paged";
import { storeFolder } from "./Shared";

// The backup files that lie at each place and in each permanent store of a card, as eggs in their lines, and all of them together.
const FIRST = 40; // of each line, and of all files together: more never have room
const MOST = 200; // at once, as the server gives
const ask = (job: JobView, more: Record<string, string | number>) => paged<Lying[]>(job.pc ?? "", `/api/disks/lying${query({ card: job.id, ...more })}`, async () => []);
// What makes them others.
export const stateOf = (job: JobView) => JSON.stringify([job.log[0]?.at, job.count, job.counts, job.copying?.ended?.at, (job as { copies?: number }).copies, job.stores, job.cloudStores?.map((s) => [s.id, s.lacks])]);
export const eggOf = (job: JobView, file: Omit<Egg, "job">): Egg => ({ ...file, job });
const CHANGED = "copies-changed";

export function useChanged(job: string, again: () => void) {
  const tell = useEffectEvent(again);
  useEffect(() => {
    const changed = (e: Event) => { if ((e as CustomEvent).detail === job) tell(); };
    window.addEventListener(CHANGED, changed);
    return () => window.removeEventListener(CHANGED, changed);
  }, [job]);
}

// Only a card that is seen asks. A folded one shows no lines, only its eggs: with a single store its log knows them all, but only files that were found can be dragged to another card.
export const hasStores = (job: JobView) => !!(job.stores?.length || job.cloudStores?.length);
export const spreads = (job: JobView) => hasStores(job) || placesOf(job).length > 1 || (!job.draft && job.method !== "sync" && may("edit"));
export function useLying(job: JobView, folded: boolean) {
  const [box, setBox] = useState<HTMLElement | null>(null), [seen, setSeen] = useState(false);
  const [lines, setLines] = useState<Lying[] | null>(null), [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!box) return;
    const watch = new IntersectionObserver((all) => setSeen(all.at(-1)!.isIntersecting)); // the last one is how it is now
    watch.observe(box);
    return () => { watch.disconnect(); setSeen(false); };
  }, [box]);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  useChanged(job.id, again);
  const read = useEffectEvent(() => ask(job, { count: FIRST })), state = stateOf(job), wanted = seen && (!folded || !job.draft);
  useEffect(() => {
    if (!wanted) return;
    let left = false;
    read().then((all) => { if (!left) setLines(all); }, () => { /* what was known stays */ });
    return () => { left = true; };
  }, [wanted, job.id, state, turn]);
  const places = useMemo(() => (lines ?? []).filter((one) => one.id !== WHOLE), [lines]);
  // Every file is an egg by itself. Those of one backup have the same number and stand next to each other, first in the backup stores and then in the permanent ones, as the lines do.
  const all = useMemo(() => places.flatMap((one) => one.eggs).sort((a, b) => a.nth - b.nth).slice(0, FIRST), [places]);
  return {
    box: setBox, all: lines ? all : undefined, by: new Map(places.map((one) => [one.id, one])), again,
    known: !!lines, whole: lines?.find((one) => one.id === WHOLE), // whole: none from a PC with an older version
    locked: places.reduce((n, one) => n + (one.locked ?? 0), 0),
    files: { count: places.reduce((n, one) => n + one.total, 0), sum: places.reduce((n, one) => n + one.bytes, 0), exact: places.every((one) => one.exact) },
  };
}
// All of them while the popup with all is open, as a ticked one can be on any page.
export function useEvery(job: JobView, revision: number) {
  const [lines, setLines] = useState<Lying[]>([]), [turn, setTurn] = useState(0), state = stateOf(job);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  useChanged(job.id, again);
  const read = useEffectEvent(async () => Promise.all((await ask(job, { count: MOST })).map(async (one) => {
    const eggs = [...one.eggs];
    while (one.id !== WHOLE && eggs.length < one.total) {
      const [more] = await ask(job, { at: one.id, start: eggs.length, count: MOST });
      if (!more?.eggs.length) break;
      eggs.push(...more.eggs);
    }
    return { ...one, eggs };
  })));
  useEffect(() => {
    let left = false;
    read().then((all) => { if (!left) setLines(all); }, () => { /* what was known stays */ });
    return () => { left = true; };
  }, [job.id, state, revision, turn]);
  return { by: new Map(lines.map((one) => [one.id, one])), whole: lines.find((one) => one.id === WHOLE), again };
}
// Where else the backup lies whose file is in one line.
export const elsewhere = (whole: Lying | undefined, file: Lying["eggs"][number]) => whole?.eggs.find((one) => one.at === file.at && one.spots.some((s) => s.id === file.spots[0].id && s.file.name === file.name))?.spots.filter((s) => s.id !== file.spots[0].id);
export const liesAt = (line: string, egg: string) => `${line}\n${egg}`;
export type Lines = Omit<ReturnType<typeof useLying>, "box">;

function Told({ job, file, menu, frame, reload, onClose }: { job: JobView; file?: Omit<Egg, "job">; menu?: MenuAt; frame: React.RefObject<HTMLElement | null>; reload: () => void; onClose: () => void }) {
  const [carried, carry] = useState<{ egg: Egg; way: Way } | null>(null);
  return <>
    {file && <EggBubble key={file.id} frame={frame} menu={menu} onClose={onClose}>
      <TimelineDetails singlePlace stored egg={eggOf(job, file)} onCarry={(egg, way) => carry({ egg, way })} onDeleted={() => { onClose(); reload(); }} />
    </EggBubble>}
    {carried && <Carry {...carried} live={job} onDone={reload} onClose={() => carry(null)} />}
  </>;
}

export const One = ({ job, file, wide, arrived = true, line, lies, picked, onPress }: { job: JobView; file: Omit<Egg, "job">; wide?: number; arrived?: boolean; line?: boolean; lies?: string; picked: boolean; onPress: (menu?: MenuAt) => void }) => (
  <CardEgg id={file.id} file={file.name} backup={line ? file.id : undefined} lies={lies} arrived={arrived} wide={wide} nth={file.nth} stamp={file.at} shapes={file.shapes} marks={file.spots} size={file.size ?? undefined} fresh={file.fresh} no={lockOf(file, job)} look={file.spots[0]?.file} stored={file.spots.some((s) => s.copy)} picked={picked} onPress={onPress} />
);

// The newest of the whole card, beside the button with all of them or in the head of a folded one. before: a later backup than this is laid. They can be dragged to a store; held: which one is.
export function CardEggs({ job, files, wide, before, frame, reload, held }: { held?: string; job: JobView; files: Lying["eggs"]; wide: number; before: string; frame: React.RefObject<HTMLElement | null>; reload: () => void }) {
  const [picked, pick] = useState(""), [menu, setMenu] = useState<MenuAt>();
  if (held && picked) pick("");
  return <>
    <EggFlow className={styles.few} ids={files.map((f) => f.id)}>{files.map((file) => <One key={file.id} job={job} line lies={liesAt(WHOLE, file.id)} file={file} wide={wide} arrived={!((file.at ?? "") > before)} picked={file.id === picked} onPress={(menu) => { setMenu(menu); pick(file.id); }} />)}</EggFlow>
    <Told job={job} menu={menu} file={files.find((f) => f.id === picked)} frame={frame} reload={reload} onClose={() => pick("")} />
  </>;
}

// In the line of a place or a store, from where they can be dragged to another. held: which one is.
export function LineEggs({ job, id, held, lines: { by, whole, again, known } }: { job: JobView; id: string; held?: string; lines: Lines }) {
  const [cell, room] = useRoom(), frame = useRef<HTMLDivElement>(null), [card, setCard] = useState<Element | null>(null), [picked, pick] = useState(""), [menu, setMenu] = useState<MenuAt>();
  const its = by.get(id), { total = 0, eggs = [] } = its ?? {}, locked = its?.locked, left = room - (locked ? 27 + String(locked).length * 8 : 0), shown = fitting(total, left, LARGE), files = eggs.slice(0, shown), chosen = files.find((f) => f.id === picked);
  if (held && picked) pick("");
  // The details are not part of the list of places, or they would look like its lines.
  const place = useCallback((node: HTMLDivElement | null) => { frame.current = node; if (node) setCard(node.closest("li")); }, []);
  return (
    <span ref={cell} className={styles.lies_here} data-bare={(known && !total) || undefined}>
      <div ref={place} className={`${styles.eggs} ${styles.small}`}>
        <EggFlow className={styles.few} ids={files.map((f) => f.id)}>{files.map((file) => <One key={file.id} job={job} line lies={liesAt(id, file.id)} file={file} picked={file.id === picked} onPress={(menu) => { setMenu(menu); pick(file.id); }} />)}</EggFlow>
        {total > shown && left >= words(total) && <button type="button" className={styles.rest} aria-haspopup="dialog" aria-label="모두 보기" onClick={() => { pick(""); showAll(job.id, id); }}>{`+${total - shown}`}</button>}
        <Locks n={locked} />
      </div>
      {card && createPortal(<div className={`${styles.eggs} ${styles.apart}`}><Told job={job} menu={menu} file={chosen && { ...chosen, also: chosen.also ?? elsewhere(whole, chosen) }} frame={frame} reload={again} onClose={() => pick("")} /></div>, card)}
    </span>
  );
}

// ---- In the popup with all of them

// A file at a place of the card that its log does not know.
export function Stray({ job, place, file, held, reload }: { job: JobView; place: string; file: Lying["eggs"][number]; held?: string; reload: () => void }) {
  const frame = useRef<HTMLElement>(null), [picked, pick] = useState(false), [menu, setMenu] = useState<MenuAt>();
  if (held && picked) pick(false);
  return (
    <figure ref={frame}>
      <One job={job} file={file} lies={liesAt(place, file.id)} picked={picked} onPress={(menu) => { setMenu(menu); pick(true); }} />
      {!file.at && <figcaption>날짜 모름</figcaption>}
      <Told job={job} menu={menu} file={picked ? file : undefined} frame={frame} reload={reload} onClose={() => pick(false)} />
    </figure>
  );
}

// The permanent stores with something in them, below the places. asked: only this one.
export function StoreShelves({ job, size, asked, revision, held, row }: Moving & { job: JobView; size: number; asked: string; revision: number }) {
  const [sums, setSums] = useState<Lying[]>([]), [turn, setTurn] = useState(0), state = stateOf(job);
  useChanged(job.id, () => setTurn((n) => n + 1));
  const read = useEffectEvent(() => ask(job, { count: size }));
  useEffect(() => {
    if (!size || job.method === "sync") return;
    let left = false;
    read().then((all) => { if (!left) setSums(all); }, () => {});
    return () => { left = true; };
  }, [job.id, job.method, state, size, revision, turn]);
  const stores = useMemo(() => [
    ...(job.stores ?? []).map((one, i) => ({ id: storeAt(one.id), title: permanentName(one.name) || `영구 저장소 ${i + 1}`, drive: undefined, at: storeFolder(job, one) })),
    ...(job.cloudStores ?? []).map((one) => ({ id: storeAt(one.id), title: one.title, drive: one.drive, at: one.drive?.s3 ? one.drive.folder : "" })),
  ], [job]);
  return stores.map((one) => { const its = sums.find((sum) => sum.id === one.id); return its && (asked ? one.id === asked : its.total > 0) && <StoreShelf key={one.id} {...one} job={job} held={held} row={row} its={its} size={size} reload={() => setTurn((n) => n + 1)} />; });
}
type Moving = { held?: string; row: (line: string) => object }; // what is dragged, and how a box shows if it takes that
function StoreShelf({ job, id, title, drive, at, its, size, held, row, reload }: Moving & { job: JobView; id: string; title: string; drive?: NonNullable<JobView["drive"]>; at: string; its: Lying; size: number; reload: () => void }) {
  const frame = useRef<HTMLElement>(null), [picked, pick] = useState(""), [menu, setMenu] = useState<MenuAt>(), [wanted, turn] = useState(1);
  if (held && picked) pick("");
  const pages = Math.max(1, Math.ceil(its.total / size)), page = Math.min(wanted, pages);
  const [far, setFar] = useState<{ of: Lying; page: number; eggs: Lying["eggs"] }>();
  const read = useEffectEvent(() => ask(job, { at: id, start: (page - 1) * size, count: size }));
  useEffect(() => {
    if (page === 1) return;
    let left = false;
    read().then(([one]) => { if (!left && one) setFar({ of: its, page, eggs: one.eggs }); }, () => {});
    return () => { left = true; };
  }, [its, page]);
  // The page before stays until the next is here.
  const eggs = page === 1 ? its.eggs : far?.eggs ?? its.eggs, spare = pages > 1 ? size - eggs.length : 0;
  return (
    <section ref={frame} aria-label={title} {...row(id)}>
      <header>
        <Mark drive={drive} size={22} />
        <h3>{title}<small>{drive ? cloudName(drive) : "폴더"}</small><CloudAccount pc={job.pc} drive={drive} of={storeAccount(id.slice(storeAt("").length))} /></h3>
        <p className={styles.sum}><b>{`${its.total}개`}</b>{sumText({ sum: its.bytes, exact: its.exact })}<Locks n={its.locked} /></p>
        <ExploreStore className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: id }} />
        {at && <p className={styles.at}>{at}</p>}
      </header>
      <div className={styles.all}>
        {eggs.map((file) => <figure key={file.id}><One job={job} file={file} lies={liesAt(id, file.id)} picked={file.id === picked} onPress={(menu) => { setMenu(menu); pick(file.id); }} /></figure>)}
        {Array.from({ length: Math.max(0, spare) }, (_, k) => <figure key={`spare ${k}`} className={styles.spare} aria-hidden="true"><i /></figure>)}
      </div>
      {pages > 1 && <div className={styles.pages}><PageNumbers page={page} pages={pages} onPage={(next) => { pick(""); turn(next); }} /></div>}
      <Told job={job} menu={menu} file={eggs.find((f) => f.id === picked)} frame={frame} reload={reload} onClose={() => pick("")} />
    </section>
  );
}
