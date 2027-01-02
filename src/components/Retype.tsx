import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { still } from "./slide";
import styles from "./Retype.module.css";

const OPEN = 200, SHUT = 130; // ms
const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)", EDGE = 6; // px around the field for its outline

// The field that a pressed name becomes, right after the button with it. It lies over the name, which keeps its place.
// It unfolds from the name to the right, and back. A wide one pushes what stands beside the name along. It can be typed in from the first moment, and what is typed is given on at once, not when it is folded.
// `wide`: may be wider than the name, as far as the line goes. `line`: what it may fill.
export default function Retype({ from, about, max, line, wide, className = "", onKeep, onClose }: { from: string; about: string; max: number; line?: string; wide?: number; className?: string; onKeep: (text: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(from);
  const field = useRef<HTMLInputElement>(null), done = useRef(false), moves = useRef<Animation>(null);
  const [out, setOut] = useState(false);
  // What stands beside the name slides away without a new layout: where it stood then, or nothing when the field does not reach it.
  const pushed = useRef<{ its: HTMLElement; at: number; move: Animation }[]>([]);
  // What no longer has room at its end goes out of sight there: `cut` is how much.
  const slid = (by: number, rtl: boolean, cut = Math.abs(by)): Keyframe => ({ transform: `translateX(${by}px)`, clipPath: rtl ? `inset(-20px -20px -20px ${cut || -20}px)` : `inset(-20px ${cut || -20}px -20px -20px)` });
  function push() {
    const its = field.current!, rtl = getComputedStyle(its).direction === "rtl", a = its.getBoundingClientRect(), timing = { duration: still() ? 0 : OPEN, easing: EASE, fill: "forwards" as const };
    const beside = [...its.closest("h2")?.parentElement?.children ?? []].filter((one): one is HTMLElement => one instanceof HTMLElement && one.tagName !== "H2" && one.role !== "alert");
    const near = beside.map((one) => one.getBoundingClientRect()).filter((one) => one.width && one.top < a.bottom && one.bottom > a.top);
    const by = near.length ? Math.max(0, ...near.map((one) => (rtl ? one.right - a.left : a.right - one.left) + 10)) * (rtl ? -1 : 1) : 0;
    // None is cut in two: how far in the last one ends that still fits.
    const cut = (one: HTMLElement) => {
      const all = one.getBoundingClientRect(), ends = [...one.querySelectorAll("button, [role=button]")].map((each) => each.getBoundingClientRect()).map((each) => (rtl ? each.left - all.left : all.right - each.right)).filter((end) => end >= Math.abs(by));
      return ends.length ? Math.max(1, Math.min(...ends) + 2) : Math.max(1, all.width);
    };
    if (by) pushed.current = beside.map((one) => ({ its: one, at: one.offsetLeft + by, move: one.animate([slid(0, rtl), slid(by, rtl, cut(one))], timing) }));
  }
  function pull() {
    const rtl = getComputedStyle(field.current!).direction === "rtl";
    for (const one of pushed.current) {
      one.move.cancel();
      one.move = one.its.animate([slid(one.at - one.its.offsetLeft, rtl), slid(0, rtl)], { duration: SHUT, easing: "ease-in" });
    }
  }
  // From the name as it is now to the whole field.
  const frames = (): Keyframe[] => {
    const its = field.current!, name = its.previousElementSibling?.querySelector("span"), rest = Math.max(0, its.offsetWidth - (name?.offsetWidth ?? 0) - 16), rtl = getComputedStyle(its).direction === "rtl";
    return [
      { clipPath: `inset(0 ${rtl ? 0 : rest}px 0 ${rtl ? rest : 0}px round 8px)`, borderColor: "transparent", outlineColor: "transparent" },
      { clipPath: `inset(-${EDGE}px round 8px)` },
    ];
  };
  useLayoutEffect(() => {
    const its = field.current!;
    if (wide) {
      const row = (line && its.closest(line)) || its.parentElement!, a = row.getBoundingClientRect(), b = its.getBoundingClientRect();
      its.style.width = `${Math.min(wide, getComputedStyle(its).direction === "rtl" ? b.right - a.left : a.right - b.left)}px`;
      push();
    }
    its.focus({ preventScroll: true });
    its.select();
    if (!still()) moves.current = its.animate(frames(), { duration: OPEN, easing: EASE });
    return () => { moves.current?.cancel(); for (const { move } of pushed.current) move.cancel(); pushed.current = []; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it comes
  }, []);
  // Folded when the name under it is the new one.
  useEffect(() => {
    if (!out) return;
    if (still()) return onClose();
    moves.current?.cancel();
    pull();
    const it = moves.current = field.current!.animate(frames().reverse(), { duration: SHUT, easing: "ease-in", fill: "forwards" });
    it.onfinish = onClose;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it goes
  }, [out]);
  function leave(keep: boolean) {
    if (done.current) return;
    done.current = true;
    if (keep) onKeep(typed.trim());
    setOut(true);
  }
  return <input ref={field} className={`${styles.field} ${className}`} aria-label={about} value={typed} maxLength={max} inert={out} onChange={(e) => setTyped(e.target.value)} onBlur={() => leave(true)} onKeyDown={(e) => {
    if (e.nativeEvent.isComposing) return; // a letter of Korean is not finished yet
    if (e.key === "Enter") { e.preventDefault(); leave(true); }
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); leave(false); }
  }} />;
}

// A light runs over a name once when the new one is kept.
export function gleam(name: HTMLElement | null) {
  if (!name || still()) return;
  const light = { backgroundImage: "linear-gradient(100deg, transparent 35%, color-mix(in srgb, currentColor 34%, transparent) 50%, transparent 65%)", backgroundSize: "300% 100%", backgroundRepeat: "no-repeat" };
  name.animate([{ ...light, backgroundPosition: "100% 0" }, { ...light, backgroundPosition: "0% 0" }], { duration: 650, delay: SHUT, easing: "ease-out" });
}
