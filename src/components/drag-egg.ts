import { type RefObject, useEffect, useRef, useState } from "react";
import { explain } from "./explain";

// An egg that is taken with the mouse or a pen and put on a store. With a finger the page is scrolled: there the buttons in the bubble do the same, or it is held a moment first (`soft`).
const FAR = 6; // px, then it is no press any more
const EDGE = 90, FAST = 22; // px from the edge of the window where the page goes along, and how far for each picture
const HOLD = 320; // ms that a finger rests on it before it is taken
const LAG = 38; // ms, about how far it is behind the pointer
// What scrolls around it in a popup. Elsewhere it is the page.
function paneOf(box: HTMLElement) {
  const dialog = box.closest("dialog");
  for (let at = box.parentElement; dialog && at && at !== dialog; at = at.parentElement) if (getComputedStyle(at).overflowY === "auto") return at;
}
export type Point = { x: number; y: number };
export type Drag = { id: string; over: string }; // over: the store it is held above, or empty

// `soft`: it lifts off where it lies and glides after the pointer, also with a finger. It is told when it was let go anywhere else, and where the ghost is then.
// `whyNot`: said at an egg that cannot be taken, once that is tried.
// `frame`: where the eggs are, each in something with data-lies. What takes one has data-store. `ghost`: what follows the pointer.
export function useDrag(frame: RefObject<HTMLElement | null>, ghost: RefObject<HTMLElement | null>, on: boolean, can: (id: string) => boolean, onDrop: (id: string, store: string, target: HTMLElement, ghostAt: Point) => void, soft?: (id: string, ghostAt: Point) => void, whyNot?: (id: string) => string): Drag | null {
  const [drag, setDrag] = useState<Drag | null>(null);
  const now = useRef({ can, onDrop, soft, whyNot }), glides = !!soft;
  useEffect(() => { now.current = { can, onDrop, soft, whyNot }; });
  useEffect(() => {
    const box = frame.current;
    if (!on || !box) return;
    let end: (() => void) | undefined, fingered = false;
    const down = (e: PointerEvent) => { // one in a popup that opened from here is for the popup
      const egg = (e.target as Element).closest<HTMLElement | SVGElement>("[data-lies]"), id = egg?.dataset.lies, finger = e.pointerType === "touch";
      if (!egg || !id || e.button || egg.closest("dialog") !== box.closest("dialog") || (finger && (!glides || !e.isPrimary)) ) return;
      const from = { x: e.clientX, y: e.clientY };
      if (!now.current.can(id)) {
        const why = finger ? "" : now.current.whyNot?.(id);
        if (!why) return;
        const all = new AbortController(), over = { capture: true, signal: all.signal }, leave = () => all.abort();
        window.addEventListener("pointermove", (e) => {
          if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < FAR) return;
          leave();
          explain(egg as HTMLElement, why);
        }, over);
        for (const name of ["pointerup", "pointercancel"]) window.addEventListener(name, leave, over);
        return;
      }
      const at = { ...from }, pane = paneOf(box);
      let held = false, over = "", picture = 0, last = 0, wait = 0;
      const lay = egg.getBoundingClientRect(), spot = glides ? { x: lay.left + lay.width / 2, y: lay.top + lay.height / 2 } : { ...from }; // spot: where the ghost is
      const grip = { x: spot.x - from.x, y: spot.y - from.y };
      const glide = () => {
        const x = at.x + grip.x, y = at.y + grip.y, time = performance.now();
        const part = !glides || matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 1 - Math.exp(-Math.min(50, last ? time - last : 16) / LAG);
        last = time;
        if (Math.hypot(x - spot.x, y - spot.y) < 0.5) { spot.x = x; spot.y = y; last = 0; return; }
        spot.x += (x - spot.x) * part;
        spot.y += (y - spot.y) * part;
        if (part < 1) schedule();
      };
      const look = () => {
        if (ghost.current) ghost.current.style.translate = `${spot.x}px ${spot.y}px`;
        const target = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-store]");
        const next = target?.dataset.store ?? "";
        if (next !== over) setDrag({ id, over: over = next });
        return target;
      };
      const follow = () => {
        picture = 0;
        if (document.hidden) return;
        const { top, bottom } = pane?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight }, by = at.y < top + EDGE ? at.y - top - EDGE : at.y > bottom - EDGE ? at.y - bottom + EDGE : 0;
        if (by && !document.elementFromPoint(at.x, at.y)?.closest("[data-dock]")) (pane ?? window).scrollBy(0, Math.max(-1, Math.min(1, by / EDGE)) * FAST);
        glide();
        look();
      };
      const schedule = () => {
        if (held && !picture && !document.hidden) picture = requestAnimationFrame(follow);
      };
      const move = (e: PointerEvent) => {
        at.x = e.clientX;
        at.y = e.clientY;
        if (held) return schedule();
        if (Math.hypot(at.x - from.x, at.y - from.y) < FAR) return;
        if (finger) return stop(); // it scrolls
        take();
      };
      const take = () => {
        held = true;
        fingered = finger;
        document.documentElement.dataset.dragging = "yes";
        getSelection()?.removeAllRanges();
        setDrag({ id, over: "" });
        schedule();
      };
      const stop = () => {
        end = undefined;
        fingered = false;
        clearTimeout(wait);
        cancelAnimationFrame(picture);
        delete document.documentElement.dataset.dragging;
        for (const [name, what] of all) window.removeEventListener(name, what as EventListener, true);
        if (held) setDrag(null);
      };
      const up = () => {
        if (held) {
          // The press that ends it is not one on the egg.
          const quiet = (e: MouseEvent) => { e.stopPropagation(); e.preventDefault(); };
          window.addEventListener("click", quiet, { capture: true, once: true });
          setTimeout(() => window.removeEventListener("click", quiet, true));
        }
        const was = held, target = held && look(), store = over;
        stop();
        if (target && store) now.current.onDrop(id, store, target, spot);
        else if (was) now.current.soft?.(id, spot);
      };
      const miss = () => { const was = held; stop(); if (was) now.current.soft?.(id, spot); };
      const key = (e: KeyboardEvent) => { if (e.key === "Escape" && held) { e.preventDefault(); e.stopPropagation(); miss(); } };
      const all = [["scroll", schedule], ["resize", schedule], ["visibilitychange", schedule], ["pointermove", move], ["pointerup", up], ["pointercancel", miss], ["blur", (e: Event) => { if (e.target === window) miss(); }], ["keydown", key]] as const;
      for (const [name, what] of all) window.addEventListener(name, what as EventListener, true);
      end = stop;
      if (finger) wait = window.setTimeout(take, HOLD);
    };
    // While a finger holds one the page does not scroll, and no menu opens.
    const still = (e: Event) => { if (fingered && e.cancelable) e.preventDefault(); };
    box.addEventListener("pointerdown", down);
    if (glides) for (const name of ["touchmove", "contextmenu"]) box.addEventListener(name, still, { passive: false });
    return () => { box.removeEventListener("pointerdown", down); box.removeEventListener("touchmove", still); box.removeEventListener("contextmenu", still); end?.(); };
  }, [frame, ghost, on, glides]);
  return drag;
}
