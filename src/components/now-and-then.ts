import { whileVisible } from "./visible-clock";
import { useEffect } from "react";

// Marks something with `data-<name>` for a moment, again and again: its styles move it only while it is marked.
// A movement that waits most of the time would keep the browser at work all the time, so it is there only while it is seen. Not when nobody looks, or when less movement is wanted.
export function nowAndThen(el: Element, name: string, { first, every, lasts }: { first: number; every: number; lasts: number }) {
  const began = performance.now() + first;
  return whileVisible(el, () => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const elapsed = performance.now() - began;
      const phase = elapsed < 0 ? elapsed : elapsed % every;
      const on = phase >= 0 && phase < lasts && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.toggleAttribute(`data-${name}`, on);
      const next = phase < 0 ? 0 : on ? lasts : every;
      timer = setTimeout(schedule, Math.ceil(next - phase));
    };
    schedule();
    return () => { clearTimeout(timer); el.removeAttribute(`data-${name}`); };
  });
}

export function useNowAndThen(find: () => Iterable<Element> | undefined, name: string, when: (i: number) => Parameters<typeof nowAndThen>[2], again: unknown) {
  useEffect(() => {
    const ends = [...(find() ?? [])].map((el, i) => nowAndThen(el, name, when(i)));
    return () => ends.forEach((end) => end());
  }, [again]); // eslint-disable-line react-hooks/exhaustive-deps -- `find` and `when` are the same each time
}
