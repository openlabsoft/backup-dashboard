import { type RefObject, useEffect, useRef, useState } from "react";

// An egg that is taken with the mouse or a pen and put on a store. With a finger the page is scrolled: there the buttons in the bubble do the same.
const FAR = 6; // px, then it is no press any more
const EDGE = 90, FAST = 22; // px from the edge of the window where the page goes along, and how far for each picture
export type Drag = { id: string; over: string }; // over: the store it is held above, or empty

// `frame`: where the eggs are, each in something with data-lies. What takes one has data-store. `ghost`: what follows the pointer.
export function useDrag(frame: RefObject<HTMLElement | null>, ghost: RefObject<HTMLElement | null>, on: boolean, can: (id: string) => boolean, onDrop: (id: string, store: string, target: HTMLElement) => void): Drag | null {
  const [drag, setDrag] = useState<Drag | null>(null);
  const now = useRef({ can, onDrop });
  useEffect(() => { now.current = { can, onDrop }; });
  useEffect(() => {
    const box = frame.current;
    if (!on || !box) return;
    let end: (() => void) | undefined;
    const down = (e: PointerEvent) => {
      const id = (e.target as Element).closest<HTMLElement>("[data-lies]")?.dataset.lies;
      if (!id || e.button || e.pointerType === "touch" || !now.current.can(id)) return;
      const from = { x: e.clientX, y: e.clientY }, at = { ...from };
      let held = false, over = "", picture = 0;
      const look = () => {
        if (ghost.current) ghost.current.style.translate = `${at.x}px ${at.y}px`;
        const target = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-store]");
        const next = target?.dataset.store ?? "";
        if (next !== over) setDrag({ id, over: over = next });
        return target;
      };
      const follow = () => {
        picture = 0;
        if (document.hidden) return;
        const { innerHeight: height } = window, by = at.y < EDGE ? at.y - EDGE : at.y > height - EDGE ? at.y - height + EDGE : 0;
        if (by && !document.elementFromPoint(at.x, at.y)?.closest("[data-dock]")) window.scrollBy(0, Math.max(-1, Math.min(1, by / EDGE)) * FAST);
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
        held = true;
        document.documentElement.dataset.dragging = "yes";
        getSelection()?.removeAllRanges();
        setDrag({ id, over: "" });
        schedule();
      };
      const stop = () => {
        end = undefined;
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
        const target = held && look(), store = over;
        stop();
        if (target && store) now.current.onDrop(id, store, target);
      };
      const key = (e: KeyboardEvent) => { if (e.key === "Escape" && held) { e.preventDefault(); e.stopPropagation(); stop(); } };
      const all = [["scroll", schedule], ["resize", schedule], ["visibilitychange", schedule], ["pointermove", move], ["pointerup", up], ["pointercancel", stop], ["blur", (e: Event) => { if (e.target === window) stop(); }], ["keydown", key]] as const;
      for (const [name, what] of all) window.addEventListener(name, what as EventListener, true);
      end = stop;
    };
    box.addEventListener("pointerdown", down);
    return () => { box.removeEventListener("pointerdown", down); end?.(); };
  }, [frame, ghost, on]);
  return drag;
}
