import { flushSync } from "react-dom";
import { calmly } from "./slide";

// Lets every card grow or shrink smoothly to what a change makes of it. The browser does it with a picture of before and one of after;
// one that cannot, or a person who wants no motion, gets the change at once.
// `held` tells where something is that stays there on the screen.
export function morph(change: () => void, held?: () => number) {
  const top = held?.();
  const make = () => {
    calmly(() => flushSync(change));
    if (held && top !== undefined) scrollBy({ top: held() - top, behavior: "instant" });
  };
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return make();
  const near = (el: Element) => { const { top, bottom } = el.getBoundingClientRect(); return bottom > -innerHeight && top < innerHeight * 2; };
  const cards = [...document.querySelectorAll<HTMLElement>("li[data-kind]")].filter(near);
  cards.forEach((el, i) => el.style.setProperty("view-transition-name", `part-${i}`));
  const tidy = () => cards.forEach((el) => el.style.removeProperty("view-transition-name"));
  document.startViewTransition(make).finished.then(tidy, tidy);
}
