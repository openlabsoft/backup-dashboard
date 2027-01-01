import { useLayoutEffect, useRef, useState } from "react";
import base from "./Backups.module.css";
import shelf from "./Files.module.css";
import look from "./PageNumbers.module.css";

const SHORT = 12; // with that many pages every number is there
// For pages in the thousands: each number is as wide as itself, and there are as many of them around the open one as the room allows. The room stays the same on every page, so the arrows do not move.
function fit(page: number, pages: number, width: number, arrow: number, gap: number) {
  const digits = (number: number) => String(number).length;
  const roomy = (number: number) => Math.max(32, digits(number) * 10 + 10), narrow = (number: number) => Math.max(28, digits(number) * 8 + 6);
  const room = Math.max(0, Math.min(width - 4 * (arrow + gap), (SHORT - 1) * (32 + gap) + roomy(pages)));
  const wide = 4 * (roomy(pages) + gap) + 32 <= room ? roomy : narrow; // the same on every page
  for (let count = 10; ; count--) {
    const start = Math.max(1, Math.min(page - Math.floor((count - 1) / 2), pages - count + 1)), end = start + count - 1;
    const numbers = Array.from({ length: count }, (_, i) => start + i);
    const dots = end < pages - 1 ? wide(1) + gap : 0;
    if (end < pages) numbers.push(pages);
    const used = numbers.reduce((sum, number) => sum + wide(number) + gap, dots - gap);
    if (used <= room || count === 1) return { room, numbers, wide };
  }
}

// boxed: they stand on the page itself and not in a box or a popup already. snug: see fit.
export default function PageNumbers({ page, pages, boxed, snug, onPage }: { page: number; pages: number; boxed?: boolean; snug?: boolean; onPage: (page: number) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const visible = pages > 1;
  useLayoutEffect(() => {
    const node = row.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);
  if (!visible) return null;

  const cell = Math.max(32, String(pages).length * 10 + 10);
  const gap = width < 400 ? 2 : 4;
  const arrow = Math.min(32, Math.floor(width / 11));
  const minimum = Math.max(30, String(pages).length * 8 + 6);
  const room = Math.floor((width - 4 * (arrow + gap) + gap) / (minimum + gap));
  const count = Math.min(10, Math.max(2, room - 2));
  const all = pages <= count + 1;
  const start = all ? 1 : Math.max(1, Math.min(page - Math.floor((count - 1) / 2), pages - count + 1));
  const end = all ? pages : start + count - 1;
  const numbers = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  if (end < pages) numbers.push(pages);
  const slots = Math.min(pages, count + 2);
  const available = (width - 4 * arrow - (slots + 3) * gap) / slots;
  const step = (label: string, to: number, back: boolean, twice: boolean) => (
    <button type="button" aria-label={label} style={back ? undefined : { gridColumn: twice ? -2 : -3 }} disabled={back ? page === 1 : page === pages} onClick={() => onPage(to)}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <g transform={back ? undefined : "rotate(180 12 12)"}>
          <path d={twice ? "M11 6l-6 6 6 6M19 6l-6 6 6 6" : "M15 6l-6 6 6 6"} />
        </g>
      </svg>
    </button>
  );
  const framed = (line: React.ReactNode) => boxed ? <div className={look.box}>{line}</div> : line;
  if (snug && pages > SHORT) {
    const { room, numbers, wide } = fit(page, pages, width, arrow, gap);
    return framed(<div ref={row} className={shelf.pages} style={{ gap, gridTemplateColumns: `repeat(2, ${arrow}px) ${room}px repeat(2, ${arrow}px)` }}>
      {step("첫 쪽", 1, true, true)}
      {step("이전 쪽", page - 1, true, false)}
      <div className={shelf.numbers} style={{ gap }}>{numbers.flatMap((number, i) => {
        const size = wide(number), button = <button key={number} type="button" className={number === page ? base.primary : undefined} aria-current={number === page ? "page" : undefined}
          style={{ width: size, fontSize: `min(1em, ${(size - 2) / (String(number).length * 0.68)}px)` }} onClick={() => onPage(number)}>{number}</button>;
        return i && number > numbers[i - 1] + 1 ? [<span key="gap" style={{ width: wide(1) }}>…</span>, button] : [button];
      })}</div>
      {step("다음 쪽", page + 1, false, false)}
      {step("마지막 쪽", pages, false, true)}
    </div>);
  }
  return framed(<div ref={row} className={shelf.pages} style={{ gap, fontSize: available < cell ? `min(1em, ${Math.max(1, available - 2) / (String(pages).length * 0.68)}px)` : undefined, gridTemplateColumns: `repeat(2, ${arrow}px) repeat(${slots}, minmax(0, ${cell}px)) repeat(2, ${arrow}px)` }}>
    {step("첫 쪽", 1, true, true)}
    {step("이전 쪽", page - 1, true, false)}
    {numbers.flatMap((number, i) => {
      const button = <button key={number} type="button" className={number === page ? base.primary : undefined} aria-current={number === page ? "page" : undefined}
        onClick={() => onPage(number)}>{number}</button>;
      return i && number > numbers[i - 1] + 1 ? [<span key="gap">…</span>, button] : [button];
    })}
    {step("다음 쪽", page + 1, false, false)}
    {step("마지막 쪽", pages, false, true)}
  </div>);
}
