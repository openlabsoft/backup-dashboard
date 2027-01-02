import { useSyncExternalStore } from "react";
import { language } from "@/i18n";
import { type Age as Old, ageOf } from "@/lib/age";
import { OLD, old } from "./format";
import styles from "./Eggs.module.css";

// One clock for all eggs, while the page is seen. Only those whose words change are drawn anew.
const heard = new Set<() => void>();
let now = Date.now(), timer: ReturnType<typeof setInterval>;
const turn = () => { if (document.hidden) return; now = Date.now(); for (const tell of heard) tell(); };
const listen = (tell: () => void) => {
  heard.add(tell);
  if (heard.size === 1) { turn(); timer = setInterval(turn, 10_000); document.addEventListener("visibilitychange", turn); }
  return () => { heard.delete(tell); if (!heard.size) { clearInterval(timer); document.removeEventListener("visibilitychange", turn); } };
};

// In the order of the language: what is the number, and what is said beside it.
type Part = { text: string; number: boolean };
function short({ n, unit }: Old): Part[] {
  const own = language === "ko" ? `${OLD[unit]}전` : language.startsWith("en") && unit === "month" ? "mo" : ""; // "m" alone is minutes
  if (own) return [{ text: String(n), number: true }, { text: own, number: false }];
  return new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "narrow" }).formatToParts(n).map(({ type, value }) => ({ text: value.replace(/\s/g, ""), number: type === "integer" })).filter(({ text }) => text);
}

// Below, in the middle, behind the numbers, only the words: the number large, the rest small and pale. What is too wide gets smaller, the number more than the rest, and then narrower.
type Sizes = { wide: number; number: number; rest: number; least: { number: number; rest: number } };
const LARGE: Sizes = { wide: 34, number: 12.6, rest: 8.4, least: { number: 11.2, rest: 7.8 } };
const SMALL: Sizes = { wide: 36, number: 12.4, rest: 9.4, least: { number: 11.6, rest: 9 } }; // a small egg, with more room beside it: what is small stays readable
const LINE = 25.8;
const ems = (text: string) => [...text].reduce((sum, c) => sum + (c > "\u2e7f" ? 0.85 : /[\d\p{Lu}mwщшжмю]/u.test(c) ? 0.62 : 0.56), 0);
const wideOf = (parts: Part[], number: number, rest: number) => parts.reduce((sum, one) => sum + ems(one.text) * (one.number ? number : rest), 0);
export default function Age({ at, small }: { at?: string; small?: boolean }) {
  const said = useSyncExternalStore(listen, () => { const age = ageOf(at, now); return age && `${age.n} ${age.unit}`; });
  if (!said) return null;
  const [n, unit] = said.split(" "), age = { n: Number(n), unit } as Old, parts = short(age), its = small ? SMALL : LARGE;
  const { number, rest } = wideOf(parts, its.number, its.rest) <= its.wide ? its : its.least, narrow = Math.min(1, its.wide / wideOf(parts, number, rest));
  return <g className={styles.age} data-age={parts.map(({ text }) => text).join("")}><title>{old(age)}</title><text y={LINE} transform={narrow < 1 ? `scale(${narrow.toFixed(3)} 1)` : undefined}>{parts.map((one, i) => <tspan key={i} data-number={one.number || undefined} fontSize={one.number ? number : rest}>{one.text}</tspan>)}</text></g>;
}