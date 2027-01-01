import { useEffect, useRef, useSyncExternalStore } from "react";
import { tr } from "@/i18n";
import { SAME } from "../lines-of";
import styles from "./Acts.module.css";
import type { Party, Spot } from "./moves";
import { idOf, type Pane } from "./pane";
import type { Explorer } from "./state";

// What is taken with the mouse or a pen: chosen files and folders, which are put on another folder, and a frame that is drawn from an empty place, which chooses all it touches.
const FAR = 6; // px, then it is no press any more
const EDGE = 48, FAST = 16; // px from the edge of what scrolls, and how far it goes for each picture
const OPENS = 700; // ms over a folded folder of the tree until it unfolds
export type Aim = { title: string; why: string } | null; // over what it is held now; why: nothing can be put there
export type Held = { party: Party; aim: Aim };

// What follows the pointer is drawn apart, so that the page is not drawn anew with every move.
let held: Held | null = null;
const listeners = new Set<() => void>();
const tell = (next: Held | null) => { held = next; for (const one of listeners) one(); };
export const useHeld = () => useSyncExternalStore((told) => { listeners.add(told); return () => { listeners.delete(told); }; }, () => held);

const spotOf = (id: string): Spot => { const [pc, path] = JSON.parse(id) as [string, string]; return { pc, path }; };
const scrollerAt = (at: Element | null) => {
  for (let one = at; one && one !== document.body; one = one.parentElement) if ((one.scrollHeight > one.clientHeight + 1 || one.scrollWidth > one.clientWidth + 1) && /auto|scroll/.test(getComputedStyle(one).overflowY)) return one;
};
// How far it goes on, to the side and down. To the side only where there is more there.
const edge = (at: Element | null | undefined, x: number, y: number): [number, number] => {
  const box = at?.getBoundingClientRect(), by = (now: number, from: number, to: number) => Math.max(-1, Math.min(1, (now < from + EDGE ? now - from - EDGE : now > to - EDGE ? now - to + EDGE : 0) / EDGE)) * FAST;
  return at && box ? [at.scrollWidth > at.clientWidth + 1 ? by(x, box.left, box.right) : 0, by(y, box.top, box.bottom)] : [0, 0];
};
// The press that ends it is not one on what lies there.
const quiet = () => {
  const stop = (e: MouseEvent) => { e.stopPropagation(); e.preventDefault(); };
  addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => removeEventListener("click", stop, true));
};

// The part of the page that shows a folder. The tree can stand in it, and is none of it.
const groundOf = (at: Element | null) => (at?.closest("[data-tree]") ? null : at?.closest<HTMLElement>("[data-ground]") ?? null);

type Drop = { party: Party; to: Spot; at: HTMLElement; why: string };
type Does = {
  why: (spot: Spot, party: Party) => string | undefined; // why nothing can be put there; undefined: not known yet
  learn: (spot: Spot) => Promise<unknown>; // finds it out
  onDrop: (drop: Drop) => void; onPin: (party: Party, at: HTMLElement) => void;
};
export function useTake(x: Explorer, does: Does, ghost: React.RefObject<HTMLElement | null>) {
  const latest = useRef({ x, does });
  useEffect(() => { latest.current = { x, does }; });
  useEffect(() => {
    let end: (() => void) | undefined;
    // Goes on until it is let go. picture: what is done for each picture while it lasts; over: whether it was let go, and not called off.
    function follow(e: PointerEvent, begin: () => boolean, picture: (x: number, y: number) => void, over: (good: boolean) => void) {
      const from = { x: e.clientX, y: e.clientY }, at = { ...from };
      let on = false, frame = 0;
      const draw = () => { picture(at.x, at.y); frame = requestAnimationFrame(draw); };
      const move = (e: PointerEvent) => {
        at.x = e.clientX; at.y = e.clientY;
        if (on || Math.hypot(at.x - from.x, at.y - from.y) < FAR) return;
        if (!begin()) return stop(false);
        on = true;
        document.documentElement.dataset.dragging = "yes";
        getSelection()?.removeAllRanges();
        draw();
      };
      const stop = (good: boolean) => {
        end = undefined;
        cancelAnimationFrame(frame);
        for (const [name, what] of all) removeEventListener(name, what as EventListener, true);
        if (!on) return;
        picture(at.x, at.y);
        delete document.documentElement.dataset.dragging;
        over(good);
      };
      const up = () => { if (on) quiet(); stop(true); };
      const key = (e: KeyboardEvent) => { if (!on) return; e.preventDefault(); e.stopPropagation(); if (e.key === "Escape") stop(false); };
      const all = [["pointermove", move], ["pointerup", up], ["pointercancel", () => stop(false)], ["blur", (e: Event) => { if (e.target === window) stop(false); }], ["keydown", key]] as const;
      for (const [name, what] of all) addEventListener(name, what as EventListener, true);
      end = () => stop(false);
    }

    function take(e: PointerEvent, party: Party, lift: () => void) {
      const { x, does } = latest.current, mine = new Set(party.entries.map((one) => idOf(party.pc, one.path))), names = new Map(party.entries.map((one) => [idOf(party.pc, one.path), one]));
      let over: HTMLElement | null = null, since = 0, looked = 0;
      const whyOf = (id: string) => (id === party.home ? SAME : mine.has(id) ? "자기 안으로는 이동과 복사 불가" : does.why(spotOf(id), party));
      // Only colours change, so nothing moves.
      const mark = () => {
        for (const one of document.querySelectorAll<HTMLElement>("[data-path]")) {
          const id = one.dataset.path!;
          one.toggleAttribute("data-held", names.has(id));
          if (one.dataset.into === undefined) continue;
          const why = whyOf(id);
          if (why === SAME) one.dataset.says = tr("지금 위치");
          one.dataset.aim = why === SAME ? "here" : why ? "no" : one === over ? "over" : why === undefined ? "" : "yes";
        }
        for (const one of document.querySelectorAll<HTMLElement>("[data-ground]")) if (one === over && held?.aim && !held.aim.why) one.dataset.aim = "over"; else delete one.dataset.aim;
        for (const one of document.querySelectorAll<HTMLElement>("[data-pin]")) one.dataset.aim = party.entries.some((its) => its.folder) ? (one === over ? "over" : "yes") : "no";
      };
      const halfAt = (at: Element | null) => { const nth = groundOf(at)?.dataset.ground, pane = nth === undefined ? undefined : x.panes[Number(nth)] ?? x.pane; return pane?.spot.kind === "folder" ? pane : undefined; };
      const find = (px: number, py: number) => {
        const at = document.elementFromPoint(px, py), on = at?.closest<HTMLElement>("[data-into]");
        if (on) return { at: on, id: on.dataset.path! };
        const pin = at?.closest<HTMLElement>("[data-pin]");
        if (pin) return { at: pin, id: "" };
        const pane = halfAt(at);
        return pane?.spot.kind === "folder" ? { at: groundOf(at)!, id: idOf(pane.pc, pane.spot.path) } : undefined;
      };
      const aimOf = (found: ReturnType<typeof find>): Aim => {
        if (!found) return null;
        if (!found.id) return { title: "즐겨찾기에 고정", why: party.entries.some((one) => one.folder) ? "" : "폴더만 고정 가능" };
        const pane = x.panes.find((one) => one.spot.kind === "folder" && idOf(one.pc, one.spot.path) === found.id), name = found.at.hasAttribute("data-ground") ? pane?.page?.name : found.at.querySelector("b")?.title || (found.at.querySelector("b") ?? found.at).textContent;
        return { title: name ?? "", why: whyOf(found.id) ?? "" };
      };
      const picture = (px: number, py: number) => {
        if (ghost.current) ghost.current.style.translate = `${px}px ${py}px`;
        const at = document.elementFromPoint(px, py), pane = scrollerAt(at), by = edge(pane, px, py), found = find(px, py), now = performance.now();
        if (by.some(Boolean)) pane!.scrollBy(...by);
        if (found?.at !== over) {
          over = found?.at ?? null;
          since = now;
          tell({ party, aim: aimOf(found) });
          mark();
          if (found?.id && whyOf(found.id) === undefined) void does.learn(spotOf(found.id)).then(() => { if (held && over === found.at) { tell({ party, aim: aimOf(found) }); mark(); } });
        } else if (now - looked > 300) { looked = now; mark(); } // lines that came meanwhile
        const turn = since && now - since > OPENS && !by.some(Boolean) && over?.querySelector<HTMLElement>(':scope > button[aria-expanded="false"]');
        if (turn) { since = 0; turn.click(); }
      };
      let last = { x: e.clientX, y: e.clientY };
      follow(e, () => { lift(); tell({ party, aim: null }); document.documentElement.dataset.taking = "yes"; mark(); return true; }, (px, py) => { last = { x: px, y: py }; picture(px, py); }, (good) => {
        const found = find(last.x, last.y);
        for (const one of document.querySelectorAll("[data-aim], [data-held]")) { for (const name of ["data-aim", "data-held", "data-says"]) one.removeAttribute(name); }
        delete document.documentElement.dataset.taking;
        tell(null);
        if (!good || !found) return;
        if (!found.id) does.onPin(party, found.at);
        else does.onDrop({ party, to: spotOf(found.id), at: found.at, why: whyOf(found.id) ?? "" });
      });
    }

    // A frame from an empty place. It is kept to the lines while they scroll.
    function frame(e: PointerEvent, pane: Pane, lines: HTMLElement) {
      const before = e.ctrlKey || e.metaKey ? [...pane.picked] : [];
      const box = document.createElement("div"), from = { x: e.clientX + lines.scrollLeft, y: e.clientY + lines.scrollTop };
      let was = "";
      box.className = styles.frame;
      follow(e, () => { document.body.append(box); return true; }, (px, py) => {
        const by = edge(lines, px, py), room = lines.getBoundingClientRect();
        if (by.some(Boolean)) lines.scrollBy(...by);
        const y = from.y - lines.scrollTop, x = from.x - lines.scrollLeft, left = Math.min(x, px), right = Math.max(x, px), top = Math.min(y, py), bottom = Math.max(y, py);
        Object.assign(box.style, { left: `${Math.max(room.left, left)}px`, width: `${Math.max(0, Math.min(room.right, right) - Math.max(room.left, left))}px`, top: `${Math.max(room.top, top)}px`, height: `${Math.max(0, Math.min(room.bottom, bottom) - Math.max(room.top, top))}px` });
        const touched = [...lines.querySelectorAll<HTMLElement>("[data-path]")].filter((one) => { const r = one.getBoundingClientRect(); return r.left < right && r.right > left && r.top < bottom && r.bottom > top; }).map((one) => spotOf(one.dataset.path!).path);
        const next = [...new Set([...before, ...touched])], key = next.join("\n");
        if (key !== was) { was = key; pane.choose(next); }
      }, (good) => { box.remove(); if (!good) pane.choose(before); });
    }

    const down = (e: PointerEvent) => {
      if (e.button || e.pointerType === "touch" || end) return;
      const at = e.target as Element, ground = groundOf(at);
      if (!ground || at.closest("input, dialog, [data-pin-row], [role=menu]")) return;
      const { x } = latest.current, pane = x.panes[Number(ground.dataset.ground)] ?? x.pane, id = at.closest<HTMLElement>("[data-path]")?.dataset.path;
      if (pane.spot.kind !== "folder" || !pane.page) return;
      if (!id) {
        const lines = at.closest<HTMLElement>("[role=listbox]") ?? at.closest<HTMLElement>("[role=grid], [role=group]");
        if (lines && !at.closest("button, a, [role=columnheader]")) frame(e, pane, lines);
        return;
      }
      const { pc, path } = spotOf(id), one = pane.pc === pc ? pane.page.entries.find((its) => its.path === path) : undefined;
      if (!one) return;
      // One that was not chosen is taken alone, and is the chosen one from then on.
      const known = pane.picked.has(path);
      take(e, { pc, home: idOf(pc, pane.spot.path), title: pane.page.name, entries: known ? pane.chosen : [one] }, () => { if (!known) pane.choose([path]); });
    };
    document.addEventListener("pointerdown", down);
    return () => { document.removeEventListener("pointerdown", down); end?.(); };
  }, [ghost]);
}
