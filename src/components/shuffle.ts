import { type RefObject, useLayoutEffect, useRef } from "react";

type Spot = { node: HTMLElement; x: number; y: number; day: string | null };

const LEAVE = 520;
const MOVE = 480;

// The places in the line of the queue change with a movement: what is gone hops and shrinks away, what takes another place glides there.
// Days carry data-day, backups data-item. "gone" is an empty layer over the line for the copies of what was taken away.
export function useShuffle(line: RefObject<HTMLElement | null>, gone: RefObject<HTMLElement | null>) {
  const before = useRef<Map<string, Spot> | null>(null);
  useLayoutEffect(() => {
    const box = line.current;
    const now = new Map<string, Spot>();
    for (const node of box?.querySelectorAll<HTMLElement>("[data-day], [data-item]") ?? []) {
      const day = node.dataset.item ? node.closest<HTMLElement>("[data-day]")!.dataset.day! : null;
      now.set(node.dataset.item ?? node.dataset.day!, { node, x: node.offsetLeft, y: node.offsetTop, day });
    }
    const old = before.current;
    before.current = now;
    if (!old || !box || !gone.current || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let left = false;
    for (const [id, { node, x, y, day }] of old) {
      if (now.has(id) || (day && !now.has(day))) continue; // a day takes its backups with it
      left = true;
      const at = day ? old.get(day)! : { x: 0, y: 0 };
      const copy = node.cloneNode(true) as HTMLElement;
      const holder = day ? document.createElement("li") : copy;
      if (day) { holder.append(copy); holder.dataset.only = ""; }
      Object.assign(holder.style, { left: `${at.x + x - box.scrollLeft}px`, top: `${at.y + y}px`, width: `${node.dataset.width}px` });
      gone.current.append(holder);
      holder.animate([
        { transform: "none", opacity: 1, easing: "ease-out" },
        { transform: "translateY(-5px) scale(1.05)", opacity: 1, offset: 0.3, easing: "ease-in" },
        { transform: "scale(0.2)", opacity: 0 },
      ], { duration: LEAVE, fill: "forwards" }).finished.catch(() => {}).finally(() => holder.remove());
    }
    for (const [id, { node, x, y, day }] of now) {
      const was = old.get(id);
      if (!was) {
        if (day && old.has(day)) node.animate([{ transform: "scale(0.3)", opacity: 0 }, { transform: "scale(1.06)", opacity: 1, offset: 0.7 }, { transform: "none" }], { duration: 420, delay: left ? LEAVE * 0.6 : 0, fill: "backwards", easing: "ease-out" });
      } else if (was.x !== x || was.y !== y) {
        node.animate([{ transform: `translate(${was.x - x}px, ${was.y - y}px)` }, { transform: "none" }], { duration: MOVE, delay: left ? LEAVE * 0.6 : 0, fill: "backwards", easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
      }
    }
  });
  // The width is written down while it is on the page: a node that was taken away has none.
  useLayoutEffect(() => { for (const { node } of before.current?.values() ?? []) node.dataset.width = String(node.offsetWidth); });
}
