import { flushSync } from "react-dom";
import { calmly } from "./slide";

// Lets every card grow or shrink smoothly to what a change makes of it. The browser does it with a picture of before and one of after;
// one that cannot, or a person who wants no motion, gets the change at once.
// `held`: a card whose lower end stays where it is on the screen. It and the cards above it do not travel there from where they were, far above the window,
// but show in their new place at once, and what the card was before fades away over them. Only what the page cannot be scrolled by is left to move (--rest).
export function morph(change: () => void, held?: HTMLElement) {
  const end = () => held!.getBoundingClientRect().bottom, root = document.documentElement.style;
  const was = held && end();
  const make = () => {
    calmly(() => flushSync(change));
    if (was === undefined) return;
    scrollBy({ top: end() - was, behavior: "instant" });
    root.setProperty("--rest", `${was - end()}px`);
  };
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return make();
  const near = (el: Element) => { const { top, bottom } = el.getBoundingClientRect(); return bottom > -innerHeight && top < innerHeight * 2; };
  const cards = [...document.querySelectorAll<HTMLElement>("li[data-kind]")].filter(near);
  const fairy = document.querySelector<HTMLElement>("[data-tori]"); // in front of the cards also while they move
  fairy?.style.setProperty("view-transition-name", "fairy");
  const stays = held ? cards.indexOf(held) : -1;
  cards.forEach((el, i) => { el.style.setProperty("view-transition-name", `part-${i}`); if (i <= stays) el.style.setProperty("view-transition-class", "stays"); });
  const tidy = () => [...cards, ...(fairy ? [fairy] : [])].forEach((el) => { el.style.removeProperty("view-transition-name"); el.style.removeProperty("view-transition-class"); });
  document.startViewTransition(make).finished.then(tidy, tidy);
}
