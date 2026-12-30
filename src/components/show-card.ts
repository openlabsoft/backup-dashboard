import { travel, TRAVEL } from "./travel";

// Said when a card has to be seen that is not: the page then shows the list, and the card in it.
export const REVEAL = "backup-reveal";
const TRIES = 40, WAIT = 50; // ms

// Goes to the card of a backup, and lets its edge shine for three seconds once it is there, so that one sees which it is.
export function showCard(id: string, left = TRIES) {
  const card = document.getElementById(id);
  if (!card?.offsetParent) {
    if (left === TRIES) window.dispatchEvent(new CustomEvent(REVEAL, { detail: id }));
    if (left) setTimeout(() => showCard(id, left - 1), WAIT);
    return;
  }
  travel(card);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dim = { outline: "4px solid transparent", outlineOffset: "3px", boxShadow: "0 0 0 0 transparent" };
  const lit = { outline: "4px solid #f0a020", outlineOffset: "3px", boxShadow: "0 0 0 10px rgb(240 160 32 / 0.35), 0 0 46px 10px rgb(240 160 32 / 0.6)" };
  card.animate(calm ? [lit, lit] : [dim, lit, dim], calm ? { duration: 3000 } : { duration: 750, iterations: 4, delay: TRAVEL * 0.75, easing: "ease-in-out" });
}
