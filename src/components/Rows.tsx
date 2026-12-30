import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

// A long list that scrolls with the page: only the lines near the window are in the page, room is kept for the others. A short list is simply there, all of it.
// The lines may be of any height, and change it. What was measured is kept; for a line that was not seen yet the usual height is taken, and what is looked at stays where it is when that was wrong.
const ALL = 40; // lines that are always drawn

type Part = { from: number; to: number; before: number; after: number }; // before, after: px kept for those that are left out
const START: Part = { from: 0, to: ALL, before: 0, after: 0 };

// Where the lines begin, for a list with these heights: one more than there are lines, the last is the end.
class Heights<T> {
  private known = new Map<string, number>();
  private usual = 0;
  private width = 0;
  private items: T[] = [];
  private starts: Float64Array | undefined;
  private measured = new WeakSet<Element>();
  constructor(private keyOf: (item: T) => string) {}
  use(items: T[], width: number) {
    if (width !== this.width) { this.known.clear(); this.usual = 0; this.measured = new WeakSet(); }
    if (items !== this.items || width !== this.width) this.starts = undefined;
    this.items = items;
    this.width = width;
  }
  measure(lines: Element[], from: number, again: boolean) {
    const all = lines.map((line, i) => ({ line, item: this.items[from + i] })).filter(({ line, item }) => item && (again || !this.measured.has(line))).map(({ line, item }) => ({ line, key: this.keyOf(item), height: line.getBoundingClientRect().height }));
    if (!this.usual && all.length) { this.usual = all.map(({ height }) => height).sort((a, b) => a - b)[all.length >> 1]; this.starts = undefined; }
    for (const { line, key, height } of all) {
      this.measured.add(line);
      if (Math.abs((this.known.get(key) ?? this.usual) - height) < 0.01) continue;
      this.known.set(key, height);
      this.starts = undefined;
    }
  }
  get all() {
    if (this.starts) return this.starts;
    const all = new Float64Array(this.items.length + 1);
    this.items.forEach((item, i) => { all[i + 1] = all[i] + (this.known.get(this.keyOf(item)) ?? this.usual); });
    return (this.starts = all);
  }
  // The line that is there, so far from the top of the list.
  at(y: number) {
    const all = this.all;
    let low = 0, high = this.items.length;
    while (low < high) { const mid = (low + high + 1) >> 1; if (all[mid] <= y) low = mid; else high = mid - 1; }
    return low;
  }
}

export default function Rows<T>({ items, keyOf, children }: { items: T[]; keyOf: (item: T) => string; children: (item: T) => React.ReactNode }) {
  const box = useRef<HTMLUListElement>(null);
  const [part, setPart] = useState(START);
  const long = items.length > ALL, { from, to, before, after } = long ? part : START;
  const kept = useRef<Heights<T>>(undefined);
  const held = useRef<{ line: Element; at: number }>(undefined);
  const fit = useRef<(again: boolean) => void>(() => {});

  useLayoutEffect(() => {
    if (!long) { kept.current = undefined; held.current = undefined; return; }
    const ul = box.current!, heights = (kept.current ??= new Heights(keyOf));
    // The first line in the window is to be where it was before the lines over it were drawn.
    if (held.current?.line.isConnected) {
      const moved = held.current.line.getBoundingClientRect().top + scrollY - held.current.at;
      if (Math.abs(moved) >= 1) scrollBy({ top: moved, behavior: "instant" });
    }
    held.current = undefined;
    fit.current = (again) => {
      const { top, width } = ul.getBoundingClientRect();
      if (!width) return; // folded away
      heights.use(items, width);
      heights.measure([...ul.children], from, again);
      const last = items.length - 1, first = Math.min(last, heights.at(-top - innerHeight)), end = Math.min(last, heights.at(innerHeight * 2 - top)) + 1;
      const next: Part = { from: first, to: end, before: heights.all[first], after: heights.all[items.length] - heights.all[end] };
      if (first === from && end === to && Math.abs(next.before - before) < 1 && Math.abs(next.after - after) < 1) return;
      const line = top < 0 && ul.children[heights.at(-top) - from];
      held.current = line ? { line, at: line.getBoundingClientRect().top + scrollY } : undefined;
      setPart(next);
    };
    fit.current(false);
  });
  useLayoutEffect(() => {
    if (!long) return;
    // In the same picture, or there would be a gap for a moment.
    const look = () => flushSync(() => fit.current(false)), again = () => flushSync(() => fit.current(true));
    const seen = new ResizeObserver(again);
    seen.observe(box.current!);
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => { seen.disconnect(); window.removeEventListener("scroll", look); window.removeEventListener("resize", look); };
  }, [long]);

  return <ul ref={box} style={long ? { paddingTop: before, paddingBottom: after, overflowAnchor: "none" } : undefined}>{(long ? items.slice(from, to) : items).map(children)}</ul>;
}
