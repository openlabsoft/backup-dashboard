import { useEffect } from "react";

// Marks something with `data-<name>` for a moment, again and again: its styles move it only while it is marked.
// A movement that waits most of the time would keep the browser at work all the time, so it is there only while it is seen. Not when nobody looks, or when less movement is wanted.
export function nowAndThen(el: Element, name: string, { first, every, lasts }: { first: number; every: number; lasts: number }) {
  let timer: ReturnType<typeof setTimeout>;
  const off = () => { el.removeAttribute(`data-${name}`); timer = setTimeout(on, every - lasts); };
  const on = () => {
    if (document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return void (timer = setTimeout(on, every));
    const { top, bottom } = el.getBoundingClientRect();
    if (bottom < 0 || top > innerHeight) return void (timer = setTimeout(on, every));
    el.setAttribute(`data-${name}`, "");
    timer = setTimeout(off, lasts);
  };
  timer = setTimeout(on, first);
  return () => { clearTimeout(timer); el.removeAttribute(`data-${name}`); };
}

export function useNowAndThen(find: () => Iterable<Element> | undefined, name: string, when: (i: number) => Parameters<typeof nowAndThen>[2], again: unknown) {
  useEffect(() => {
    const ends = [...(find() ?? [])].map((el, i) => nowAndThen(el, name, when(i)));
    return () => ends.forEach((end) => end());
  }, [again]); // eslint-disable-line react-hooks/exhaustive-deps -- `find` and `when` are the same each time
}
