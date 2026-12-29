import { flushSync } from "react-dom";

const TIME = 320; // ms
const GAP = 18; // px between the boxes of the form

// The page keeps its place: what was pressed stays where it is on the screen, whatever comes or goes above it.
// Near the end of the page that needs room below, which is given back as soon as the page is scrolled up.
function room() {
  const natural = () => scrollY + (document.querySelector("main")?.getBoundingClientRect().bottom ?? 0);
  const want = () => scrollY + innerHeight;
  const fit = () => {
    if (want() <= natural()) return leave();
    document.body.style.minHeight = `${want()}px`;
  };
  const leave = () => { document.body.style.minHeight = ""; removeEventListener("scroll", fit); };
  document.body.style.minHeight = `${want()}px`;
  addEventListener("scroll", fit, { passive: true });
  return { fit, leave };
}
let given: ReturnType<typeof room> | undefined;
export const giveBack = () => given?.leave();

// Makes a change in a form in which boxes grow, shrink, come and go: they do so smoothly, and `held` does not move.
export function glide(held: Element, boxes: () => (HTMLElement | null | undefined)[], change: () => void) {
  const all = boxes().filter((b): b is HTMLElement => !!b);
  const top = held.getBoundingClientRect().top;
  const before = all.map((b) => b.offsetHeight);
  given?.leave();
  given = room();
  flushSync(change);
  const hold = () => { const off = held.getBoundingClientRect().top - top; if (Math.abs(off) > 0.5) scrollBy({ top: off, behavior: "instant" }); };
  hold();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return given.fit();
  const how = { duration: TIME, easing: "cubic-bezier(0.3, 0, 0.2, 1)" };
  all.forEach((box, i) => {
    const after = box.offsetHeight, clip = { overflow: "hidden" };
    if (after && before[i]) {
      if (after !== before[i]) box.animate([{ height: `${before[i]}px`, ...clip }, { height: `${after}px`, ...clip }], how);
      // What it holds now comes in, below its title and the field that was changed.
      for (const part of [...box.children].slice(2)) part.animate([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], how);
    } else if (after) box.animate([{ height: "0px", marginBottom: `-${GAP}px`, opacity: 0, ...clip }, { height: `${after}px`, marginBottom: "0px", opacity: 1, ...clip }], how);
    else if (before[i]) {
      // It is gone at once; a copy of it closes in its place.
      const copy = box.cloneNode(true) as HTMLElement;
      copy.hidden = false;
      copy.inert = true;
      copy.querySelectorAll("[name], [id]").forEach((el) => { el.removeAttribute("name"); el.removeAttribute("id"); });
      box.after(copy);
      copy.animate([{ height: `${before[i]}px`, marginBottom: "0px", opacity: 1, ...clip }, { height: "0px", marginBottom: `-${GAP}px`, opacity: 0, ...clip }], how).finished.catch(() => {}).finally(() => copy.remove());
    }
  });
  hold();
  const until = performance.now() + TIME + 60;
  const follow = () => { hold(); if (performance.now() < until) requestAnimationFrame(follow); else given?.fit(); };
  requestAnimationFrame(follow);
}
