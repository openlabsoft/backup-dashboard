import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { JobView, PcView } from "@/lib/types";
import styles from "./Backups.module.css";
import Fold from "./Fold";
import { Group } from "./Pcs";
import Guard from "./Guard";
import PageNumbers from "./PageNumbers";
import { moving, TIME } from "./slide";
import { useHold } from "./virtual-line";

// The backup cards, PC by PC. Only those near the window are in the page, however many there are: the room of the others is left empty, as high as they are.
// How high one is, is measured while it is there; one that was never there counts as high as the first one of its kind.
const GUESS = { line: 80, whole: 1000, over: 70 }; // px, until the first one was measured
const PRESSED = 8; // the last cards that somebody used stay in the page: they keep what is open in them
const LINGER = TIME + 160; // ms: what was in sight stays while something opens or closes above it

export type Section = { pc: PcView; refresh: boolean; jobs: JobView[]; current: JobView[]; count: number; page: number; total: number; here: boolean; folded: boolean }; // here: this PC is shown
type Props = {
  sections: Section[];
  several: boolean;
  brief: boolean;
  pcPage: number; // of the PCs, ten at a time
  pcPages: number;
  onPcPage: (page: number) => void;
  onPage: (pc: string, page: number) => void;
  onNear: (pcs: string[]) => void; // PCs of which cards that are near are not here yet
  isShort: (job: JobView) => boolean;
  stays: string[]; // cards that have to be in the page wherever they are
  onTuck: (pc: string, folded: boolean) => void;
  card: (job: JobView, pc: PcView, found: boolean) => React.ReactNode;
};

type Sizes = { line: Map<string, number>; whole: Map<string, number>; over: Map<string, number>; usual: Partial<typeof GUESS>; gap: number; width: number };
const none = (): Sizes => ({ line: new Map(), whole: new Map(), over: new Map(), usual: {}, gap: 14, width: 0 });
// There is one such list on the page. What is known of it is no part of what is drawn: how high things are, which cards were used last,
// and of the last picture where it was, what was in sight and all that was in the page.
type Near = { from: number; to: number };
const sizes = none();
let pressed: string[] = [];
let last: { near?: Near; seen: Set<string>; there: Set<string> } = { seen: new Set(), there: new Set() };

const cardsIn = (box: Element) => [...box.querySelectorAll<HTMLElement>(":scope > li[data-kind]")];

export default function CardList({ sections, several, brief, pcPage, pcPages, onPcPage, onPage, onNear, isShort, stays, onTuck, card }: Props) {
  const top = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null);
  const pcBar = useRef<HTMLDivElement>(null);
  // The numbers that were pressed, and where they stay in the window until all above them has its height. free: somebody scrolls meanwhile, so they go along.
  const pinned = useRef<{ bar: HTMLElement; y?: number; free?: boolean } | null>(null);
  const [near, setNear] = useState<Near>({ from: -Infinity, to: 2 * innerHeight }); // px from the top of the list
  const [, again] = useState(0);

  const heightOf = (job: JobView) => { const kind = isShort(job) ? "line" : "whole"; return sizes[kind].get(job.id) ?? sizes.usual[kind] ?? GUESS[kind]; };
  const found = useMemo(() => sections.map(({ current }) => current), [sections]);

  // What is in the page. Whatever was in sight stays for a moment, unless it is scrolling that changed the picture.
  const still = last.near === near ? last.seen : new Set<string>();
  const must = new Set(stays);
  const shown = new Set<string>(); // cards
  const titles = new Set<string>(); // PCs
  const highs = sections.map(() => 0);
  let y = 0, first = true;
  sections.forEach(({ pc, jobs, here, folded }, i) => {
    if (here) {
      const from = y, over = several ? sizes.over.get(pc.id) ?? sizes.usual.over ?? GUESS.over : 0;
      y += over;
      if (!folded) for (const job of found[i]) {
        const high = heightOf(job);
        if (first || (y + high >= near.from && y <= near.to)) { shown.add(job.id); titles.add(pc.id); }
        first = false;
        y += high + sizes.gap;
      }
      if (!folded && found[i].length) y -= sizes.gap;
      highs[i] = y - from;
      if (i === 0 || still.has(`pc ${pc.id}`) || (y >= near.from && from <= near.to)) titles.add(pc.id);
    }
    if (must.size) for (const { id } of jobs) if (must.has(id)) { shown.add(id); titles.add(pc.id); }
    if (here) for (const { id } of found[i]) if (pressed.includes(id) || still.has(id)) { shown.add(id); titles.add(pc.id); }
  });

  useHold([...shown]);
  const lacks = sections.flatMap(({ pc, current, refresh }) => (current.some((job) => (refresh || "indexOnly" in job) && shown.has(job.id)) ? pc.id : [])).join();
  useEffect(() => { if (lacks) onNear(lacks.split(",")); }, [lacks, onNear]);

  // They are under what changes its height: the window goes along with them. Where it cannot, there is room above them or at the end.
  const keep = () => {
    if (!pinned.current) return;
    const { bar, y } = pinned.current, tail = end.current!;
    if (!bar.offsetParent) {
      tail.style.height = bar.style.marginTop = "";
      pinned.current = null;
    } else if (y !== undefined) {
      const room = () => parseFloat(bar.style.marginTop) || 0, had = room();
      const delta = bar.getBoundingClientRect().top - y, above = Math.max(0, Math.ceil(had - scrollY - delta));
      if (above !== had) bar.style.marginTop = above ? `${above}px` : "";
      const now = bar.getBoundingClientRect().top - y;
      const height = tail.offsetHeight + innerHeight + scrollY + now - document.documentElement.scrollHeight;
      tail.style.height = `${Math.max(0, Math.ceil(height))}px`;
      if (now) scrollBy({ top: now, behavior: "instant" });
    }
  };
  const release = () => { if (pinned.current?.bar) pinned.current.bar.style.marginTop = ""; };
  useLayoutEffect(release, [isShort, pcPages]);

  const measure = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    keep();
    const before = last.there;
    last = { near, seen: last.seen, there: shown };
    const begin = top.current!, box = end.current!.parentElement!;
    const places = new Map(sections.map((one, i) => [one.pc.id, i]));
    const uls = () => [...box.querySelectorAll<HTMLElement>(":scope [data-cards]")];

    // Learns how high everything is that is in the page. True: the first of its kind was among them, so that all the guesses are better now.
    const learn = () => {
      let better = false;
      const width = begin.getBoundingClientRect().width;
      if (width !== sizes.width) { Object.assign(sizes, none(), { width }); better = true; }
      let above = 0; // px that came in above the window
      for (const ul of uls()) {
        if (!ul.offsetParent) continue;
        sizes.gap = parseFloat(getComputedStyle(ul).rowGap) || 0;
        for (const li of cardsIn(ul)) {
          if (li.hidden) continue;
          const kind = li.dataset.line === undefined ? "whole" : "line", { height, bottom } = li.getBoundingClientRect(), id = li.id;
          const was = sizes[kind].get(id);
          if (was === undefined && !before.has(id) && bottom < 0) above += height - (sizes.usual[kind] ?? GUESS[kind]);
          if (was !== height) sizes[kind].set(id, height);
          if (sizes.usual[kind] === undefined && !moving(li)) { sizes.usual[kind] = height; better = true; }
        }
      }
      // The room a PC takes besides its cards, told from where the next one begins.
      const rows = [...box.querySelectorAll<HTMLElement>(":scope > [data-pc]")];
      rows.forEach((row, n) => {
        const id = row.dataset.pc!, i = places.get(id), next = rows[n + 1];
        if (!next || i === undefined || places.get(next.dataset.pc!) !== i + 1 || moving(row.parentElement!)) return;
        let cards = 0;
        if (!sections[i].folded && found[i].length) { cards = -sizes.gap; for (const job of found[i]) cards += heightOf(job) + sizes.gap; }
        const over = next.getBoundingClientRect().top - row.getBoundingClientRect().top - cards;
        if (over <= 0) return;
        sizes.over.set(id, over);
        if (sizes.usual.over === undefined && sections[i].jobs.length) { sizes.usual.over = over; better = true; }
      });
      return { better, above };
    };
    // Where the window is now, and what is in sight.
    const find = () => {
      const at = -begin.getBoundingClientRect().top, spare = Math.max(500, innerHeight * 0.75);
      const inSight = (one: Element) => { const { top, bottom } = one.getBoundingClientRect(); return bottom > 0 && top < innerHeight; };
      last.seen = new Set([...uls().flatMap((ul) => (ul.offsetParent ? cardsIn(ul) : [])).filter(inSight).map((li) => li.id), ...[...box.querySelectorAll<HTMLElement>(":scope > [data-pc]")].filter(inSight).map((row) => `pc ${row.dataset.pc}`)]);
      // Only when half of what there is to spare is used up, and not back and forth when something turns out a little higher.
      const off = Math.max(near.from - at + spare, at + innerHeight + spare - near.to, near.to - near.from - innerHeight - 3 * spare);
      return off < spare / 2 ? near : { from: at - spare, to: at + innerHeight + spare };
    };
    const settle = (better: boolean) => { const next = find(); if (next !== near) setNear(next); else if (better) again((n) => n + 1); };
    measure.current = () => {
      const { better, above } = learn();
      // The browser keeps what is seen in its place when something above it turns out higher or lower than it was taken for. Where it does not, it is done here.
      if (above && (document.documentElement.style.overflowAnchor === "none" || !CSS.supports("overflow-anchor", "auto"))) scrollBy({ top: above, behavior: "instant" });
      // At the end of the page it stays there, also when what came in turns out higher.
      const root = document.documentElement, atEnd = scrollY > 0 && scrollY + innerHeight >= root.scrollHeight - 2;
      flushSync(() => settle(better));
      if (atEnd && scrollY + innerHeight < root.scrollHeight - 2) scrollTo({ top: root.scrollHeight, behavior: "instant" });
      if (!pinned.current?.free) keep();
    };

    const { better } = learn();
    // What comes in by scrolling was there all along: it does not make its entrance now.
    if (before.size) for (const ul of uls()) for (const li of cardsIn(ul)) if (!before.has(li.id) && !still.size) for (const one of li.getAnimations({ subtree: true })) if (one instanceof CSSAnimation && one.effect?.getComputedTiming().endTime !== Infinity) one.finish();
    settle(better);
  });

  // What only stayed for a moment goes again.
  const lingers = shown.size;
  useEffect(() => {
    const timer = setTimeout(() => { last.seen = new Set(); if (pinned.current && !lacks) pinned.current = { bar: pinned.current.bar }; again((n) => n + 1); }, LINGER);
    return () => clearTimeout(timer);
  }, [sections, brief, isShort, lingers, lacks]);

  useEffect(() => {
    const box = end.current!.parentElement!;
    let asked = 0;
    const look = () => {
      cancelAnimationFrame(asked);
      asked = 0;
      if (pinned.current?.free && pinned.current.y !== undefined) pinned.current.y = pinned.current.bar.getBoundingClientRect().top;
      measure.current();
    };
    const soon = () => { asked ||= requestAnimationFrame(look); };
    const sizer = new ResizeObserver(soon);
    sizer.observe(box);
    const use = ({ target }: Event) => { const id = (target as Element).closest?.("li[data-kind]")?.id; if (id && pressed[0] !== id) pressed = [id, ...pressed.filter((one) => one !== id)].slice(0, PRESSED); };
    const free = () => { if (pinned.current) pinned.current.free = true; };
    for (const kind of ["wheel", "touchmove", "pointerdown", "keydown"]) addEventListener(kind, free, { capture: true, passive: true });
    addEventListener("scroll", look, { passive: true });
    addEventListener("resize", soon);
    for (const kind of ["pointerdown", "focusin", "keydown"]) box.addEventListener(kind, use);
    return () => {
      cancelAnimationFrame(asked);
      sizer.disconnect();
      for (const kind of ["wheel", "touchmove", "pointerdown", "keydown"]) removeEventListener(kind, free, true);
      removeEventListener("scroll", look);
      removeEventListener("resize", soon);
      for (const kind of ["pointerdown", "focusin", "keydown"]) box.removeEventListener(kind, use);
    };
  }, []);

  // A short last page can otherwise force the browser to scroll up before the next paint.
  function turn(bar: HTMLElement, change: () => void) {
    const tail = end.current!;
    const y = bar.getBoundingClientRect().top;
    release();
    pinned.current = { bar, y };
    tail.style.height = `${innerHeight}px`;
    change();
  }

  const parts: React.ReactNode[] = [];
  let empty = 0;
  const room = (key: string) => { if (empty > 0) parts.push(<div key={`before ${key}`} className={styles.room} style={{ height: empty }} />); empty = 0; };
  sections.forEach(({ pc, jobs, count, here, folded, page, total }, i) => {
    if (!titles.has(pc.id)) { empty += highs[i]; return; }
    room(pc.id);
    const goes = here && !folded, cards: React.ReactNode[] = [], isIn = goes || jobs.some(({ id }) => shown.has(id)) ? new Set(found[i]) : undefined;
    let left = 0, many = 0;
    const gap = (key: string) => { if (many) cards.push(<li key={`before ${key}`} className={styles.room} aria-hidden="true" style={{ height: left + (many - 1) * sizes.gap }} />); left = many = 0; };
    if (isIn) for (const job of jobs) {
      const its = isIn.has(job);
      if (shown.has(job.id) && !("indexOnly" in job)) { if (its) gap(job.id); cards.push(card(job, pc, its)); }
      else if (its) { left += heightOf(job); many++; }
    }
    gap("end");
    parts.push(
      <Fragment key={pc.id}>
        {several && here && <Group pc={pc} count={count} open={!folded} onFold={() => { release(); onTuck(pc.id, !folded); }} />}
        {several && goes && !count && <p className={styles.empty}>등록된 백업 없음</p>}
        <Fold open={!folded}>
          <Guard reason={!pc.online && "연결 끊김"}>
            <ul data-cards className={styles.list} hidden={!here} data-brief={brief || undefined}>{cards}</ul>
          </Guard>
          {here && total > 1 && <div data-card-pages={pc.id} style={{ paddingBlock: "var(--apart)" }}>
            <PageNumbers boxed page={page} pages={total} onPage={(next) => { if (next !== page) turn([...end.current!.parentElement!.querySelectorAll<HTMLElement>("[data-card-pages]")].find((el) => el.dataset.cardPages === pc.id)!, () => onPage(pc.id, next)); }} />
          </div>}
        </Fold>
      </Fragment>,
    );
  });
  room("end");
  return <>
    {pcPages > 1 && <div ref={pcBar}><PageNumbers boxed page={pcPage} pages={pcPages} onPage={(next) => { if (next !== pcPage) turn(pcBar.current!, () => onPcPage(next)); }} /></div>}
    <div ref={top} />{parts}<div ref={end} />
  </>;
}
