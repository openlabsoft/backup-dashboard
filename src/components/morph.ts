import { flushSync } from "react-dom";

// Lets every card grow or shrink smoothly to what a change makes of it. The browser does it with a picture of before and one of after;
// one that cannot, or a person who wants no motion, gets the change at once.
export function morph(change: () => void) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const near = (el: Element) => { const { top, bottom } = el.getBoundingClientRect(); return bottom > -innerHeight && top < innerHeight * 2; };
  const cards = [...document.querySelectorAll<HTMLElement>("li[data-kind]")].filter(near);
  const all = [...cards, ...document.querySelectorAll<HTMLElement>("[data-tori]")]; // Tori flies above the cards
  all.forEach((el, i) => el.style.setProperty("view-transition-name", `part-${i}`));
  const tidy = () => all.forEach((el) => el.style.removeProperty("view-transition-name"));
  document.startViewTransition(() => flushSync(change)).finished.then(tidy, tidy);
}
