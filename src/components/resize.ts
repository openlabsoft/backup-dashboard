import { flushSync } from "react-dom";

const TIME = 320; // ms

// Makes a change with `held`, a field in a box that grows or shrinks smoothly at its lower end. What lies above stays where it is: see still.ts.
export function resize(held: HTMLElement, change: () => void) {
  const box = held.closest<HTMLElement>("[data-box]");
  if (!box || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const before = box.offsetHeight;
  flushSync(change);
  const how = { duration: TIME, easing: "cubic-bezier(0.3, 0, 0.2, 1)" };
  // What lies below the field that was changed comes in.
  const all = [...box.children], from = all.findIndex((part) => part.contains(held));
  for (const part of all.slice(from + 1)) part.animate([{ opacity: 0 }, { opacity: getComputedStyle(part).opacity }], how);
  box.animate([{ height: `${before}px`, overflow: "hidden" }, { height: `${box.offsetHeight}px`, overflow: "hidden" }], how);
}
