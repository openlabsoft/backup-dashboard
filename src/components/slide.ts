import { flushSync } from "react-dom";

// How everything on the page opens and closes: the same time and the same curve everywhere.
export const TIME = 240; // ms, the same as --slide in globals.css
export const how = { duration: TIME, easing: "cubic-bezier(0.3, 0, 0.2, 1)" };
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// While a change is made that moves in another way (see morph.ts), nothing opens by itself.
let calm = false;
export function calmly(change: () => void) {
  calm = true;
  try { change(); } finally { calm = false; }
}

const running = new Map<HTMLElement, Animation>();
// Whether something in it is just opening or closing.
export const moving = (at: Element) => [...running.keys()].some((box) => at.contains(box));
// Lets a box grow to its height, or shrink to nothing, and says when that is over. What lies below is pushed along. Pressed again on the way, it turns round from where it is.
// Only what can be seen moves: a box longer than the window grows as far as its end and has the rest at once, and one that is out of sight changes at once. So it takes no longer with thousands of lines in it.
export function slide(box: HTMLElement, open: boolean, over?: () => void) {
  const last = running.get(box), now = getComputedStyle(box), from = last && { height: now.height, opacity: now.opacity };
  last?.cancel();
  running.delete(box);
  // What opens inside of it at the same time is simply open: it could not be told how high it will be.
  if (open) for (const [one, its] of running) if (box.contains(one)) { its.cancel(); running.delete(one); }
  const { top, height } = box.getBoundingClientRect(), room = Math.min(height, innerHeight - Math.max(0, top));
  if (calm || still() || room <= 0 || top + height < 0) return over?.();
  const { paddingTop, paddingBottom } = now, shut = { height: `calc(${paddingTop} + ${paddingBottom})`, opacity: 0 }, whole = { height: `${room}px`, opacity: 1 }, [begin, end] = open ? [shut, whole] : [whole, shut];
  const it = box.animate([{ overflow: "hidden", ...begin, ...from }, { overflow: "hidden", ...end }], { ...how, fill: "both" });
  running.set(box, it);
  // The first picture after a big change can take longer than the whole way: it starts when that one is drawn.
  it.pause();
  requestAnimationFrame(() => requestAnimationFrame(() => { if (running.get(box) === it) it.play(); }));
  // It lets go only when what comes after is drawn, or the box would be there again for a moment.
  it.onfinish = () => { running.delete(box); if (over) flushSync(over); it.cancel(); };
}
