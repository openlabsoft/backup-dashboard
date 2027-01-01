import { useRef } from "react";
import styles from "./Columns.module.css";
import { useExplorer } from "./state";

// How wide the columns of a list are, as the user left them: of the list, of the ones in the left and right half, and of the files on the start page. None: as the style has it, where the name takes what is left.
export type Lists = "full" | "left" | "right" | "home";
export type Cols = Partial<Record<Lists, Record<string, number>>>;
// Below that the title and something of the text could not be read.
const LEAST: Record<string, number> = { name: 150, at: 92, card: 84, where: 134, bytes: 62 };
const MOST = 1600, STEP = 16;
const least = (id: string) => LEAST[id] ?? 80;

const tracks = (wide: Record<string, number>, ids: string[]) => ids.map((id) => `${wide[id]}px`).join(" ");
// For what holds the lines: once one column was moved all of them have a width of their own, as in the file manager of Windows. What is too wide then is scrolled to.
export function ownCols(cols: Cols, of: Lists, ids: string[]) {
  const wide = cols[of];
  return wide && ids.every((id) => wide[id] > 0) ? { "data-cols": "", style: { "--cols": tracks(wide, ids) } as React.CSSProperties } : {};
}

// The line at the end of a column title. It is pulled to make the column wider or narrower; pressed twice the column fits what is in it.
export default function ColumnEdge({ of, id, ids, text }: { of: Lists; id: string; ids: string[]; text: string }) {
  const { cols, setCols } = useExplorer(), line = useRef<HTMLDivElement>(null), held = useRef<{ x: number; was: Record<string, number>; now: number; moved?: boolean }>(undefined);
  const list = () => line.current!.closest<HTMLElement>("[data-columns]")!, rtl = () => document.documentElement.dir === "rtl";
  const fit = (to: number) => Math.round(Math.max(least(id), Math.min(MOST, to)));
  // As they stand now, whoever gave them their width.
  const now = () => Object.fromEntries([...list().querySelectorAll<HTMLElement>("[data-col]")].map((one) => [one.dataset.col!, Math.round(one.getBoundingClientRect().width)]));
  const show = (wide: Record<string, number>) => { const its = list(); its.dataset.cols = ""; its.style.setProperty("--cols", tracks(wide, ids)); };
  const back = () => { const its = list(), { style } = ownCols(cols, of, ids); if (style) return its.style.setProperty("--cols", (style as Record<string, string>)["--cols"]); delete its.dataset.cols; its.style.removeProperty("--cols"); };
  const keep = (wide: Record<string, number>) => { show(wide); setCols({ ...cols, [of]: wide }); };
  const leave = (good: boolean) => {
    const its = held.current;
    held.current = undefined;
    delete document.documentElement.dataset.edge;
    if (its?.moved) { if (good) keep({ ...its.was, [id]: its.now }); else back(); }
  };
  // Every line is a grid by itself: with this column as wide as its text in all of them, the widest one tells.
  function toText() {
    const its = list(), was = now(), nth = ids.indexOf(id);
    show(was);
    its.style.setProperty("--cols", ids.map((one) => (one === id ? "max-content" : `${was[one]}px`)).join(" "));
    its.dataset.fit = "";
    const all = [...its.querySelectorAll<HTMLElement>("[role=row]")].map((row) => row.children[nth + 1].getBoundingClientRect().width);
    delete its.dataset.fit;
    keep({ ...was, [id]: fit(Math.ceil(Math.max(...all)) + 1) });
  }
  function key(e: React.KeyboardEvent) {
    if (e.key === "Escape" && held.current) return leave(false);
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const by = { ArrowLeft: -STEP, ArrowRight: STEP }[e.key];
    if (e.key !== "Enter" && !by) return;
    e.preventDefault();
    e.stopPropagation();
    if (!by) return toText();
    const was = now();
    keep({ ...was, [id]: fit(was[id] + (rtl() ? -by : by)) });
  }
  return (
    <div ref={line} className={styles.edge} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={`${text} 너비`} aria-valuenow={cols[of]?.[id]} aria-valuemin={least(id)} aria-valuemax={MOST} onKeyDown={key}
      onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.button) return;
        e.stopPropagation();
        e.currentTarget.focus({ preventScroll: true }); // for Escape
        e.currentTarget.setPointerCapture(e.pointerId);
        const was = now();
        held.current = { x: e.clientX + list().scrollLeft, was, now: was[id] };
        document.documentElement.dataset.edge = "";
      }}
      onPointerMove={(e) => {
        const its = held.current, by = its && (e.clientX + list().scrollLeft - its.x) * (rtl() ? -1 : 1);
        if (!its || (!its.moved && Math.abs(by!) < 2)) return; // a press that trembles
        its.moved = true;
        its.now = fit(its.was[id] + by!);
        show({ ...its.was, [id]: its.now });
      }}
      onPointerUp={() => leave(true)} onPointerCancel={() => leave(false)} onDoubleClick={toText} />
  );
}
