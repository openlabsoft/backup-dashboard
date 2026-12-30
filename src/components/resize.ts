import { flushSync } from "react-dom";
import { how, still } from "./slide";

const MOVES = "resize";
// Makes a change with `held`, a field in a box that grows or shrinks smoothly at its lower end. What lies above stays where it is: see still.ts.
export function resize(held: HTMLElement, change: () => void) {
  const box = held.closest<HTMLElement>("[data-box]");
  if (!box || still()) return change();
  const before = box.offsetHeight;
  for (const last of box.getAnimations()) if (last.id === MOVES) last.cancel(); // still on its way: it goes on from where it is
  flushSync(change);
  // What lies below the field that was changed comes in.
  const all = [...box.children], from = all.findIndex((part) => part.contains(held));
  for (const part of all.slice(from + 1)) part.animate([{ opacity: 0 }, { opacity: getComputedStyle(part).opacity }], how);
  box.animate([{ height: `${before}px`, overflow: "hidden" }, { height: `${box.offsetHeight}px`, overflow: "hidden" }], { ...how, id: MOVES });
}

// A box that is new opens to its height, and one that goes closes before it is taken away.
const shut = { height: "0px", paddingBlock: "0px", marginTop: "-23px", opacity: 0, overflow: "hidden" };
export function open(box: HTMLElement) {
  if (!still()) box.animate([shut, { height: `${box.offsetHeight}px`, overflow: "hidden" }], how);
}
export async function close(box: HTMLElement) {
  if (!still()) await box.animate([{ height: `${box.offsetHeight}px`, overflow: "hidden" }, shut], { ...how, fill: "forwards" }).finished.catch(() => {});
}
