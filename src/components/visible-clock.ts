import { useEffect, useEffectEvent, useState, type RefObject } from "react";

type Watch = (inside: boolean) => void;
const watchers = new Map<Element, { inside: boolean; callbacks: Set<Watch> }>();
let observer: IntersectionObserver | undefined;
const visibility = () => {
  for (const { callbacks, inside } of watchers.values()) callbacks.forEach((fn) => fn(inside && !document.hidden));
};

// Share one observer even when a page contains hundreds of eggs.
export function whileVisible(element: Element, start: () => () => void) {
  let stop: (() => void) | undefined;
  return observeVisibility(element, (shown) => {
    if (shown) stop ??= start();
    else { stop?.(); stop = undefined; }
  });
}

export function observeVisibility(element: Element, sync: Watch) {
  observer ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const item = watchers.get(target);
      if (!item) continue;
      item.inside = isIntersecting;
      item.callbacks.forEach((fn) => fn(isIntersecting && !document.hidden));
    }
  });
  if (!watchers.size) document.addEventListener("visibilitychange", visibility);
  const item = watchers.get(element) ?? { inside: false, callbacks: new Set<Watch>() };
  watchers.set(element, item);
  item.callbacks.add(sync);
  observer.observe(element);
  if (item.callbacks.size > 1 || document.hidden) sync(item.inside && !document.hidden);
  return () => {
    sync(false);
    item.callbacks.delete(sync);
    if (!item.callbacks.size) { observer?.unobserve(element); watchers.delete(element); }
    if (!watchers.size) document.removeEventListener("visibilitychange", visibility);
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
    if (!runs || !Number.isFinite(origin) || !ref.current) return;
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
