import { useLayoutEffect, useRef, useState } from "react";

// Of long lists only what is near the window is drawn. The rest keeps its room, so that nothing moves and the scrollbar stays right.
const FAR = 900; // px

// One of a list whose parts differ in height. `like`: those that say the same here are about as high as each other.
const tall = new Map<string, number>();
const calls = new WeakMap<Element, (near: boolean) => void>();
let watch: IntersectionObserver | undefined;
const watcher = () => (watch ??= new IntersectionObserver((seen) => { for (const { target, isIntersecting } of seen) calls.get(target)?.(isIntersecting); }, { rootMargin: `${FAR}px 0px` }));
export function Near({ like, first, children }: { like: string; first: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [near, setNear] = useState(false);
  useLayoutEffect(() => {
    const it = box.current!, { top, bottom } = it.getBoundingClientRect(), all = watcher();
    if (top < innerHeight + FAR && bottom > -FAR) setNear(true);
    calls.set(it, (now) => {
      if (!now && it.firstChild) tall.set(it.dataset.like!, it.offsetHeight);
      setNear(now || it.contains(document.activeElement));
    });
    all.observe(it);
    return () => all.unobserve(it);
  }, []);
  return <div ref={box} data-like={like} style={near ? undefined : { height: tall.get(like) ?? first }}>{near && children}</div>;
}

// Many of the same size next to each other, as many as fit, and then in the next line.
export function Tiles({ count, wide, high, className, children }: { count: number; wide: number; high: number; className?: string; children: (from: number, to: number) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [now, setNow] = useState({ each: 1, from: 0, to: 0 });
  useLayoutEffect(() => {
    const it = box.current!;
    const look = () => {
      const { top, width } = it.getBoundingClientRect(), each = Math.max(1, Math.floor(width / wide));
      const from = Math.max(0, Math.floor((-top - FAR) / high)) * each, to = Math.min(count, Math.max(0, Math.ceil((innerHeight + FAR - top) / high)) * each);
      setNow((was) => (was.each === each && was.from === from && was.to === to ? was : { each, from, to }));
    };
    look();
    const seen = new ResizeObserver(look);
    seen.observe(it);
    seen.observe(document.body); // something above it can open
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => { seen.disconnect(); window.removeEventListener("scroll", look); window.removeEventListener("resize", look); };
  }, [count, wide, high]);
  const { each, from, to } = now;
  return (
    <div ref={box} style={{ height: Math.ceil(count / each) * high }}>
      <div className={className} style={{ display: "grid", gridTemplateColumns: `repeat(${each}, minmax(0, 1fr))`, gridAutoRows: high, transform: `translateY(${(from / each) * high}px)` }}>{children(from, to)}</div>
    </div>
  );
}
