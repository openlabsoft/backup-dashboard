import { useCallback, useContext, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WHOLE } from "@/lib/lying";
import type { Egg } from "@/lib/file-eggs";
import type { JobView } from "@/lib/types";
import Carry, { holds, stays, type Way } from "./Carry";
import CarryMany, { type Aim, together } from "./CarryMany";
import { Depots, StorePcs } from "./depots";
import { type Point, useDrag } from "./drag-egg";
import styles from "./Dragged.module.css";
import type { Several } from "./EggMenu";
import eggs from "./Eggs.module.css";
import { explain } from "./explain";
import files from "./Files.module.css";
import { cardAt, headOf, lineAt, markHeads, refusedAt as refusedBecause, shelvesAt as shelvesFor, someCard } from "./heads";
import { nameOf } from "./kinds";
import { HAS, landing, liesIn, type Line, lockOf, lying, lyingDrop, NO_STORES, refusedBy } from "./lines-of";
import Mark from "./Mark";
import { may } from "./me";
import { eggOf, elsewhere, liesAt, type Lines, One } from "./Lying";
import NameTags from "./NameTags";

// An egg of a card that is dragged to one of its lines: a bubble there asks whether it is moved or copied.
// One beside the button with all files, or in the head of a folded card, is one file too. The stores of the card are at the bottom of the window meanwhile, as their lines can be folded away or out of sight.
// On the head of a card, its own or another one, it is asked first into which store of that card.
// In the popup with all of them the ticked ones go together, and in an open card the marked ones.
type Let = { id: string; ids: string[]; at: Point; to?: Line; card?: JobView; dock?: boolean; over?: boolean; phase: "asks" | "gone" | "back" }; // where it was let go; dock: at the bottom of the window; gone: it went there; over: one with its name is there already
type Ways = { folded?: boolean; popup?: HTMLElement | null; partyOf?: (id: string) => string[]; onBegin?: () => void; onDone?: () => void }; // popup: the layer above it that what is lifted stands in; partyOf: which ones go along, with itself
export type Dragged = ReturnType<typeof useDragged>;
const BACK = 300, FADE = 200, SAID = 1500; // ms

export function useDragged(job: JobView, { by, all, whole, again }: Pick<Lines, "by" | "whole" | "again"> & Partial<Pick<Lines, "all">>, lines: Line[], { folded, popup, partyOf, onBegin, onDone }: Ways = {}) {
  const into = popup ?? document.body, inPopup = popup !== undefined;
  const [box, setBox] = useState<HTMLElement | null>(null), frame = useRef<HTMLElement | null>(null), ghost = useRef<HTMLDivElement>(null);
  const [rest, setRest] = useState<Let | null>(null), [node, setNode] = useState<HTMLElement | null>(null);
  const find = (id: string) => {
    const [line, egg] = id.split("\n");
    const file = (line === WHOLE ? all : by.get(line)?.eggs)?.find((one) => one.id === egg);
    if (!file) return;
    return { line, egg: { ...eggOf(job, file), also: file.also ?? elsewhere(whole, file) } };
  };
  const alone = (egg: Egg, to: Line, over = false) => { const lies = lying(egg, (s) => liesIn(s, to), !!to.to); return (!over || lies !== HAS) && lies || to.no || holds(egg, job); };
  const eggsOf = (ids: string[]) => ids.flatMap((id) => find(id)?.egg ?? []), idsOf = (id: string) => { const ids = partyOf?.(id) ?? [id]; return eggsOf(ids).length > 1 ? ids : [id]; };
  const refuses = (ids: string[], to: Line, over = false) => { const all = eggsOf(ids); return all.length ? together(all.map((egg) => alone(egg, to, over))) : "조회 불가"; };
  const aim = (egg: Egg, line: string): Aim => {
    const to = lines.find((one) => one.id === line)!, own = job.stores?.find((s) => !s.depot && s.id === to.to);
    return { why: alone(egg, to, true), to: { pc: job.pc ?? "", depot: own ? "" : to.to!, ...(own && { store: own.id }), cloud: !!to.drive, title: to.title } };
  };
  // The same for a store of the card on whose head it is put.
  const pcs = useContext(StorePcs), depots = useContext(Depots);
  const aimAt = (card: JobView, egg: Egg, line: string): Aim => {
    if (card.id === job.id) return aim(egg, line);
    const to = lineAt(card, line);
    return { why: refusedBy(card, to, egg, pcs, true), to: { pc: card.pc ?? "", depot: to.to!, cloud: !!to.drive, title: to.title } };
  };
  const shelvesAt = (card: JobView, party: Egg[]) => shelvesFor(card, party, pcs, depots, aimAt);
  const refusedAt = (card: JobView, party: Egg[]) => refusedBecause(card, party, aimAt);
  // Those that go along can be sent from the menu of the right button too: then the store is chosen in a window.
  const [sends, send] = useState<{ eggs: Egg[]; way: Way } | null>(null);
  const several: Several = (id) => {
    const eggs = eggsOf(idsOf(id)), fixed = (egg: Egg) => holds(egg, job) || (may("delete") ? stays(egg.spots[0], true) : "권한 없음");
    return eggs.length < 2 ? undefined : { count: eggs.length, no: (way) => together(eggs.map((egg) => (way === "move" ? fixed(egg) : holds(egg, job)))) || (takersOf(eggs).length ? "" : "놓을 수 있는 저장소 없음"), carry: (way) => send({ eggs, way }) };
  };
  const takersOf = (eggs: Egg[]) => lines.filter((to) => to.to && !together(eggs.map((egg) => alone(egg, to, true))));
  const shelfOf = ({ id, title, drive }: Line) => ({ id, title, drive, pc: "", free: job.rooms?.[id]?.free });
  const drag = useDrag(frame, ghost, !!box, (id) => !rest && !!find(id), (id, store, target, at) => {
    const to = lines.find((one) => one.id === store), its = find(id), ids = idsOf(id), card = cardAt(store);
    if (card && its) {
      const reason = refusedAt(card, eggsOf(ids));
      if (reason && ghost.current) explain(ghost.current, reason);
      return setRest({ id, ids, at, card, phase: reason ? "back" : "asks" });
    }
    if (!to || !its) return setRest({ id, ids, at, phase: "back" });
    const over = refuses(ids, to) === HAS && may("delete"), reason = refuses(ids, to, over);
    if (reason && ghost.current) explain(ghost.current, reason, lyingDrop(reason) ? SAID : undefined);
    setRest({ id, ids, at, to, dock: !!target.closest("[data-dock]"), over, phase: reason ? "back" : "asks" });
  }, (id, at) => setRest({ id, ids: idsOf(id), at, phase: "back" }));
  const id = drag?.id ?? rest?.id, ids = drag ? idsOf(drag.id) : rest?.ids ?? [], party = eggsOf(ids), many = ids.length > 1, now = id ? find(id) : undefined;
  const [kept, keep] = useState<typeof now>(); // it is gone from its line once it was moved
  if (drag && now && kept?.egg.id !== now.egg.id) keep(now);
  const its = now ?? (rest && kept);

  const onHead = drag?.over ?? (rest?.phase === "asks" && rest.card ? headOf(rest.card.id) : undefined), held = !!drag;
  const mark = useEffectEvent((over: string) => markHeads(over, held, (card) => (held ? refusedAt(card, party) : over === headOf(card.id) ? "" : NO_STORES)));
  useLayoutEffect(() => (onHead === undefined ? undefined : mark(onHead)), [onHead, held]);

  // Until it is answered it stays where it was let go, also when the page scrolls. Then it goes back, or into its new line.
  const phase = rest?.phase, x = rest?.at.x ?? 0, y = rest?.at.y ?? 0, from = rest?.id, dock = rest?.dock, leaves = many || !!rest?.card; // leaves: what sends it does not wait here
  const start = useRef(0); // how far down the lines were when it was let go
  useLayoutEffect(() => {
    const el = ghost.current, home = frame.current;
    if (!el || !home || !phase) return;
    const put = () => { el.style.translate = `${x}px ${dock ? y : y + home.getBoundingClientRect().top - start.current}px`; };
    if (phase === "asks") start.current = home.getBoundingClientRect().top;
    if (phase !== "back") {
      put();
      window.addEventListener("scroll", put, true);
      window.addEventListener("resize", put);
    }
    let move: Animation | undefined;
    if (phase !== "asks") {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const egg = phase === "back" ? [...home.querySelectorAll(`[data-lies="${CSS.escape(from!)}"]`)].map((one) => one.getBoundingClientRect()).find(({ width }) => width) : undefined;
      move = el.animate(egg ? [{ translate: el.style.translate }, { translate: `${egg.left + egg.width / 2}px ${egg.top + egg.height / 2}px` }] : [{ opacity: 1 }, { opacity: 0, scale: "0.6" }], { duration: still ? 0 : egg ? BACK : FADE, easing: "cubic-bezier(0.3, 0.9, 0.4, 1)", fill: "forwards" });
      if (phase === "back" || leaves) move.onfinish = () => setRest(null);
    }
    return () => { window.removeEventListener("scroll", put, true); window.removeEventListener("resize", put); move?.cancel(); };
  }, [phase, x, y, from, dock, leaves]);

  const attach = useCallback((el: HTMLElement | null) => { frame.current = el; setBox(el); }, []);
  const place = useCallback((el: HTMLDivElement | null) => { ghost.current = el; setNode(el); }, []);
  const lifted = drag || rest;
  // The stores that take it, or why none does, and those that have it.
  const no = its ? lockOf(its.egg, job) : "", known = !id || !its || holds(its.egg, job) ? [] : lines.filter((to) => to.to).map((to) => ({ ...to, ...landing((over) => refuses(ids, to, over)) })).filter(({ drop }) => drop !== "no"), takes = known.some(({ why }) => !why);
  return {
    frame: attach, several, held: lifted ? id : undefined,
    row: (line: string) => {
      const to = lines.find((one) => one.id === line)!, { drop, tag } = drag ? landing((over) => refuses(ids, to, over)) : {};
      return { className: styles.row, "data-store": line, "data-tag": tag, "data-drop": drop ?? (drag ? (drag.over === line ? "over" : "yes") : rest?.phase === "asks" && rest.to?.id === line ? "over" : undefined) };
    },
    shown: <>
      {lifted && id && its && <style>{`${(many ? ids : [liesAt(its.line, its.egg.id)]).map((one) => `[data-lies="${CSS.escape(one)}"]`).join()}{opacity:.3}`}</style>}
      {lifted && its && createPortal(<div ref={place} className={`${styles.ghost} ${eggs.eggs}`} data-back={rest?.phase === "back" || undefined} data-folded={folded || undefined} data-many={many || undefined} aria-hidden="true" inert>{[its.egg, ...party.filter((egg) => egg.id !== its.egg.id).slice(0, many ? 2 : 0)].map((egg) => <One key={egg.id} job={job} file={egg} picked={false} onPress={() => {}} />)}</div>, into)}
      {drag && its && (many ? <NameTags into={into} ghost={ghost} text={`${ids.length}개`} /> : <NameTags into={into} ghost={ghost} text={its.egg.name} name={its.egg.name} from={drag.id} />)}
      {its && (inPopup || its.line === WHOLE) && (drag || (rest?.dock && rest.phase !== "back")) && createPortal(<div className={files.dock} data-dock="yes">
        <h3>영구 저장소</h3>
        <div>{known.map(({ id, title, drive, drop, tag }) => <span key={id} data-store={id} data-drop={drop ?? ((drag ? drag.over : rest?.to?.id) === id ? "over" : "yes")}><Mark drive={drive} size={18} />{title}{tag && <small data-lying>{tag}</small>}</span>)}{drag && !takes && <small>{!inPopup && someCard((card) => card.id !== job.id && !refusedAt(card, party)) ? "다른 카드에 놓을 수 있음" : no || "놓을 수 있는 저장소 없음"}</small>}</div>
      </div>, into)}
      {sends && <CarryMany way={sends.way} eggs={sends.eggs} aim={aim} cardOf={() => job} shelves={takersOf(sends.eggs).map(shelfOf)} onBegin={() => onBegin?.()} onDone={() => { again(); onDone?.(); }} onClose={() => send(null)} />}
      {rest?.card && rest.phase === "asks" && node && <CarryMany anchor={node} eggs={party} card={nameOf(rest.card)} shelves={shelvesAt(rest.card, party)} aim={(egg, line) => aimAt(rest.card!, egg, line)} cardOf={() => job}
        onBegin={() => { onBegin?.(); setRest((was) => was && { ...was, phase: "gone" }); }} onDone={() => { again(); onDone?.(); }} onClose={() => setRest((was) => (!was || was.phase === "gone" ? was : { ...was, phase: "back" }))} />}
      {rest?.to && many && rest.phase === "asks" && node && <CarryMany anchor={node} eggs={party} store={rest.to.id} aim={aim} cardOf={() => job} shelves={[shelfOf(rest.to)]}
        onBegin={() => { onBegin?.(); setRest((was) => was && { ...was, phase: "gone" }); }} onDone={() => { again(); onDone?.(); }} onClose={() => setRest((was) => (!was || was.phase === "gone" ? was : { ...was, phase: "back" }))} />}
      {rest?.to && !many && rest.phase !== "back" && its && node && <Carry anchor={node} over={rest.over} route={{ from: lines.find((one) => (its.line === WHOLE ? liesIn(its.egg.spots[0], one) : one.id === its.line))?.title ?? "", to: rest.to.title }} egg={its.egg} live={job} way="" to={rest.to.to} there={job.pc ?? ""}
        onDone={(good) => { again(); onDone?.(); if (good) setRest((was) => was && { ...was, phase: "gone" }); }} onClose={(went) => setRest((was) => (went || !was ? null : { ...was, phase: "back" }))} />}
    </>,
  };
}
