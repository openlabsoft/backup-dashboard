import { useEffect, useEffectEvent, useState, type RefObject } from "react";

// Run only while both the page and the element are visible. Recheck immediately on return.
export function whileVisible(element: Element | null, start: () => () => void) {
  let inside = !element, stop: (() => void) | undefined;
  const sync = () => {
    if (inside && !document.hidden) stop ??= start();
    else { stop?.(); stop = undefined; }
  };
  const observer = element && new IntersectionObserver((entries) => {
    inside = entries[entries.length - 1].isIntersecting;
    sync();
  });
  if (element) observer?.observe(element);
  document.addEventListener("visibilitychange", sync);
  sync();
  return () => {
    inside = false;
    observer?.takeRecords();
    observer?.disconnect();
    document.removeEventListener("visibilitychange", sync);
    stop?.();
  };
}

// Check at the next displayed unit boundary. Only a changed reading needs a React update.
export function useClock(ref: RefObject<Element | null>, runs: boolean, reading: (at: number) => string | number, origin = 0, unit = 1000) {
  const [, tick] = useState(0);
  // eslint-disable-next-line react-hooks/purity -- live values also refresh on incoming data
  const at = Date.now();
  const check = useEffectEvent((now: number) => {
    if (reading(now) !== reading(at)) tick((n) => n + 1);
  });
  useEffect(() => {
    if (!runs || !Number.isFinite(origin)) return;
    return whileVisible(ref.current, () => {
      let timer: ReturnType<typeof setTimeout>;
      const look = () => {
        const now = Date.now();
        check(now);
        timer = setTimeout(look, unit - ((now - origin) % unit + unit) % unit);
      };
      look();
      return () => clearTimeout(timer);
    });
  }, [ref, runs, origin, unit]);
  return at;
}
