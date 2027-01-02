import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { how, still } from "./slide";

const shut = { height: "0px", minHeight: "0px", paddingBlock: "0px", borderTopWidth: "0px", opacity: 0, overflow: "hidden" };
const MOVES = "resize"; // as in resize.ts: one of them takes over from the other
function grow(box: HTMLElement, from: number, more?: PropertyIndexedKeyframes) {
  for (const last of box.getAnimations()) if (last.id === MOVES) last.cancel(); // `from` is as far as it was
  const to = box.offsetHeight;
  if (!still() && from && (more || from !== to)) box.animate({ height: [`${from}px`, `${to}px`], overflow: ["hidden", "hidden"], ...more }, { ...how, id: MOVES });
  return to;
}
// How high it was drawn last, also when something in it changed by itself.
function useDrawn(box: RefObject<HTMLElement | null>) {
  const height = useRef(0);
  useEffect(() => {
    const seen = new ResizeObserver(() => { height.current = box.current?.offsetHeight ?? 0; });
    if (box.current) seen.observe(box.current);
    return () => seen.disconnect();
  }, [box]);
  return height;
}

// A box that shows something else once `turn` is another one: its height glides there, what is new comes in, and its footer stays at the lower end all the way. Nothing in it can be pressed by mistake meanwhile.
export function useTurn(box: RefObject<HTMLElement | null>, turn: unknown) {
  const drawn = useDrawn(box), last = useRef(turn);
  useLayoutEffect(() => {
    const its = box.current, from = drawn.current;
    if (!its || last.current === turn) return;
    last.current = turn;
    if (still() || !from) return;
    const by = from - grow(its, from, { pointerEvents: ["none", "none"] });
    for (const part of its.children) part.animate(part.tagName === "FOOTER" ? { transform: [`translateY(${by}px)`, "none"] } : { opacity: [0, 1] }, how);
  }, [box, turn, drawn]);
}

// Two things in the same spot of a box: what is marked data-in with `name` unfolds while the lines marked data-out with it fold, and back. Together they change the height evenly, so what lies below glides.
// Says whether it is on its way: until then both are there. `lines`: which lines there are, `of`: whose they are. Other lines of the same one change the height smoothly as well.
export function useSwap(box: RefObject<HTMLElement | null>, name: string, open: boolean, lines: string, of: string) {
  const [was, setWas] = useState(open), [moves, setMoves] = useState(false);
  if (open !== was) { setWas(open); setMoves(true); }
  const running = useRef(new Map<HTMLElement, { it: Animation; grows: boolean }>()), last = useRef({ lines, of }), drawn = useDrawn(box);
  useLayoutEffect(() => {
    const its = box.current, all = running.current;
    if (!its || !moves) return;
    for (const part of all.keys()) if (!part.isConnected) all.delete(part);
    const since = [...all.values()][0]?.it.currentTime ?? 0;
    for (const part of its.querySelectorAll<HTMLElement>(`:scope > :is([data-in="${name}"], [data-out="${name}"])`)) {
      const grows = (part.dataset.in !== undefined) === open, now = all.get(part);
      if (now?.grows === grows) continue;
      if (now) { now.it.reverse(); now.grows = grows; continue; } // pressed again on the way: it turns round from where it is
      const whole = { height: `${part.offsetHeight}px`, opacity: 1, overflow: "hidden" };
      const it = part.animate(grows ? [shut, whole] : [whole, shut], { ...how, duration: still() ? 0 : how.duration, fill: "both" });
      it.currentTime = since;
      all.set(part, { it, grows });
      it.onfinish = () => {
        if (!all.size) return;
        const before = its.offsetHeight, over = [...all.values()];
        all.clear();
        flushSync(() => setMoves(false));
        for (const one of over) one.it.cancel();
        grow(its, before);
      };
    }
  }, [box, name, moves, open, lines]);
  useLayoutEffect(() => {
    const its = box.current, old = last.current;
    if (!its) return;
    if (!moves && old.of === of && old.lines !== lines) grow(its, drawn.current);
    last.current = { lines, of };
  });
  return moves;
}