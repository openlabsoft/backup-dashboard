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

function short({ n, unit }: Old) {
  if (language === "ko") return `${n}${OLD[unit]}전`;
  if (language.startsWith("en") && unit === "month") return `${n}mo`; // "m" alone is minutes
  return new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "narrow" }).format(n).replace(/\s/g, "");
}

// At the lower left, behind the numbers: its box goes a little under its own. As wide as its words; long ones are drawn narrower, and smaller only then.
const LEFT = -19, WIDE = 24.8, PAD = 1.4, SIZE = 10, UNDER = 1.6, NARROW = 0.74;
const ems = (text: string) => [...text].reduce((sum, c) => sum + (c > "\u2e7f" ? 0.92 : /[\d\p{Lu}mwщшжмю]/u.test(c) ? 0.66 : 0.56), 0);
export default function Age({ at }: { at?: string }) {
  const said = useSyncExternalStore(listen, () => { const age = ageOf(at, now); return age && `${age.n} ${age.unit}`; });
  if (!said) return null;
  const [n, unit] = said.split(" "), age = { n: Number(n), unit } as Old, text = short(age), room = WIDE;
  const size = Math.min(SIZE, room / ems(text) / NARROW), full = ems(text) * size, taken = Math.max(11, Math.min(room, full));
  return <g className={styles.age} data-age={text}><title>{old(age)}</title><rect x={LEFT} y="10.7" width={PAD + taken + (taken === room ? UNDER : PAD)} height="11.5" rx="4.4" /><text x={LEFT + PAD + taken / 2} y={16.45 + size * 0.36} fontSize={size} {...(full > room && { textLength: room, lengthAdjust: "spacingAndGlyphs" })}>{text}</text></g>;
}