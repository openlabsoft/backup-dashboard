import { type DragEvent, type PointerEvent as Press, type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";

// Things in a row, or in several, whose order is changed by dragging them with the mouse. It is kept in this browser.
const FAR = 6; // pixels until a press becomes a drag
const QUICK = { duration: 170, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" };

// The order that was kept. What is new since then comes after what it follows by itself, and what is gone is left out.
export function merged<T extends string>(all: readonly T[], kept: readonly unknown[]): T[] {
  const order = [...new Set(kept)].filter((id): id is T => all.includes(id as T));
  for (const [i, id] of all.entries()) if (!order.includes(id)) order.splice(i ? order.indexOf(all[i - 1]) + 1 : 0, 0, id);
  return order;
}
const load = (name: string): unknown[] => { try { const kept: unknown = JSON.parse(localStorage.getItem(name) ?? "[]"); return Array.isArray(kept) ? kept : []; } catch { return []; } };

// all: every one there can be, as they stand at first; shown: whether it is there now. items: which elements in the frame they are, one for each that is shown.
export function useArrange<T extends string>(name: string, all: readonly T[], shown: (id: T) => boolean, items: string) {
  const frame: RefObject<HTMLDivElement | null> = useRef(null);
  const [kept, setKept] = useState(() => load(name)), [moving, setMoving] = useState<T[] | null>(null);
  const full = merged(all, kept), order = moving ?? full.filter(shown);

  function take(e: Press<HTMLElement>) {
    if (e.button || e.pointerType === "touch" || e.ctrlKey || !frame.current) return;
    const box = frame.current, its = () => [...box.querySelectorAll<HTMLElement>(items)];
    const from = its().findIndex((one) => one.contains(e.target as Node)), first = order;
    if (from < 0 || first.length < 2 || its().length !== first.length) return;
    const id = first[from], pointer = e.pointerId, { clientX, clientY } = e, rects = its().map((one) => one.getBoundingClientRect()), edge = box.getBoundingClientRect(), mine = rects[from];
    const back = getComputedStyle(box).direction === "rtl";
    let now = first, x = clientX, y = clientY, moved = false;
    const held = () => its()[now.indexOf(id)];
    // The one that is held follows the mouse, and stays in the frame.
    const follow = () => {
      const one = held(), within = (at: number, size: number, low: number, high: number) => Math.max(low, Math.min(at, high - size));
      one.style.translate = "";
      const lies = one.getBoundingClientRect();
      one.dataset.held = "";
      one.style.translate = `${within(mine.left + x - clientX, lies.width, edge.left, edge.right) - lies.left}px ${within(mine.top + y - clientY, lies.height, edge.top, edge.bottom) - lies.top}px`;
    };
    // The others slide from where they were to where they are now.
    const show = (next: T[]) => {
      const before = new Map(its().map((one, i) => [now[i], one.getBoundingClientRect()]));
      const last = held();
      last.style.translate = "";
      delete last.dataset.held;
      flushSync(() => setMoving(next));
      now = next;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      for (const [i, one] of its().entries()) {
        for (const old of one.getAnimations()) if (old.id === name) old.cancel();
        const was = before.get(now[i]), is = one.getBoundingClientRect();
        if (still || now[i] === id || !was || (was.left === is.left && was.top === is.top)) continue;
        one.animate([{ translate: `${was.left - is.left}px ${was.top - is.top}px` }, { translate: "0px 0px" }], { ...QUICK, id: name });
      }
    };
    const move = (at: PointerEvent) => {
      if (at.pointerId !== pointer || (!moved && Math.hypot(at.clientX - clientX, at.clientY - clientY) < FAR)) return;
      if (!moved) { moved = true; flushSync(() => setMoving(first)); box.dataset.arranging = ""; document.documentElement.style.cursor = "grabbing"; }
      x = at.clientX;
      y = Math.max(edge.top + 1, Math.min(at.clientY, edge.bottom - 1));
      // By where they stood at first, so that it never flickers between two places.
      const to = rects.filter((r, i) => i !== from && (y > r.bottom || (y >= r.top && (back ? x < r.left + r.width / 2 : x > r.left + r.width / 2)))).length;
      const next = first.filter((one) => one !== id);
      next.splice(to, 0, id);
      if (next.some((one, i) => one !== now[i])) show(next);
      follow();
    };
    const end = (at?: Event) => {
      if (at instanceof PointerEvent && at.pointerId !== pointer) return;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      removeEventListener("keydown", stop, true);
      if (!moved) return;
      // The press that ends it opens nothing.
      const press = (click: Event) => { click.preventDefault(); click.stopPropagation(); };
      addEventListener("click", press, true);
      setTimeout(() => removeEventListener("click", press, true));
      const one = held(), was = one.getBoundingClientRect(), good = at?.type === "pointerup";
      if (!good) show(first);
      const lies = held();
      lies.style.translate = "";
      delete lies.dataset.held;
      const is = lies.getBoundingClientRect();
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) lies.animate([{ translate: `${was.left - is.left}px ${was.top - is.top}px` }, { translate: "0px 0px" }], { ...QUICK, id: name });
      delete box.dataset.arranging;
      document.documentElement.style.cursor = "";
      if (good && now.some((one, i) => one !== first[i])) {
        // Those that are not shown now keep their places.
        const rest = [...now], next = full.map((one) => (first.includes(one) ? rest.shift()! : one));
        setKept(next);
        try { localStorage.setItem(name, JSON.stringify(next)); } catch { /* only for now then */ }
      }
      setMoving(null);
    };
    const stop = (at: KeyboardEvent) => { if (at.key === "Escape") { at.preventDefault(); at.stopPropagation(); end(); } };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    addEventListener("keydown", stop, true);
  }
  return { order, frame, on: { onPointerDown: take, onDragStart: (e: DragEvent) => e.preventDefault() } };
}