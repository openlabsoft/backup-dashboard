import { useLayoutEffect, useMemo, useRef, useState } from "react";

// Of long lists only what is near the window is drawn. The rest keeps its room, so that nothing moves and the scrollbar stays right.
const FAR = 900; // px

// One of a list whose parts differ in height. `like`: those that say the same here are about as high as each other.
const tall = new Map<string, number>();
const calls = new WeakMap<Element, (near: boolean) => void>();
let watch: IntersectionObserver | undefined;
const watcher = () => (watch ??= new IntersectionObserver((seen) => { for (const { target, isIntersecting } of seen) calls.get(target)?.(isIntersecting); }, { rootMargin: `${FAR}px 0px` }));
export function Near({ like, first, children, keep, stable }: { like: string; first: number; children: React.ReactNode | (() => React.ReactNode); keep?: boolean; stable?: boolean }) {
  const box = useRef<HTMLDivElement>(null), [near, setNear] = useState(false);
  const [measured, remember] = useState<{ like: string; height: number }>();
  useLayoutEffect(() => {
    const it = box.current!, { top, bottom } = it.getBoundingClientRect(), all = watcher();
    if (top < innerHeight + FAR && bottom > -FAR) setNear(true);
    calls.set(it, (now) => {
      if (!now && it.firstChild && it.offsetHeight) {
        const size = { like: it.dataset.like!, height: it.getBoundingClientRect().height };
        tall.set(size.like, size.height);
        remember(size);
      }
      setNear(now || it.contains(document.activeElement));
    });
    all.observe(it);
    return () => all.unobserve(it);
  }, []);
  const show = near || keep;
  // An unseen shelf must not change height just because another shelf was measured.
  const estimate = useMemo(() => tall.get(like) ?? first, [like, first]);
  const height = measured?.like === like ? measured.height : stable ? estimate : tall.get(like) ?? first;
  return <div ref={box} data-like={like} style={show ? undefined : { height }}>{show && (typeof children === "function" ? children() : children)}</div>;
}
