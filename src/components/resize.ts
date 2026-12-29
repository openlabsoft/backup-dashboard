import { flushSync } from "react-dom";

const TIME = 320; // ms

// The end of the page may not come up while somebody looks at it, or all of it would move: room is left below, and given back once it is out of sight.
const giveBack = () => {
  const end = document.querySelector("main")?.getBoundingClientRect().bottom ?? 0;
  if (end < innerHeight) return;
  document.body.style.minHeight = "";
  removeEventListener("scroll", giveBack);
};
export function leaveRoom() {
  document.body.style.minHeight = "";
  removeEventListener("scroll", giveBack);
}

// Makes a change in a box, which grows or shrinks smoothly at its lower end. The browser may not scroll along: what lies above stays where it is.
export function resize(box: HTMLElement, change: () => void) {
  const before = box.offsetHeight, page = document.documentElement;
  page.style.overflowAnchor = "none";
  document.body.style.minHeight = `${Math.ceil(scrollY + innerHeight)}px`;
  flushSync(change);
  const done = () => { page.style.overflowAnchor = ""; addEventListener("scroll", giveBack, { passive: true }); giveBack(); };
  const after = box.offsetHeight;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  const how = { duration: TIME, easing: "cubic-bezier(0.3, 0, 0.2, 1)" };
  // What it holds now comes in, below its title and the field that was changed.
  for (const part of [...box.children].slice(2)) part.animate([{ opacity: 0 }, { opacity: getComputedStyle(part).opacity }], how);
  box.animate([{ height: `${before}px`, overflow: "hidden" }, { height: `${after}px`, overflow: "hidden" }], how).finished.catch(() => {}).finally(done);
}
