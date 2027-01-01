import { useRef } from "react";
import styles from "./Edge.module.css";
import { useExplorer } from "./state";

// How wide the parts of the page are, as the user left them: the folders at the left, the details at the right, the share of the left one of two halves, and the folders in each half. None: as it is at first.
export type Wide = { tree?: number; details?: number; half?: number; ltree?: number; rtree?: number };
const PARTS = {
  tree: { text: "폴더 목록 너비", usual: 300, min: 260, max: 640, share: 0.4, step: 16 },
  details: { text: "세부 정보 너비", usual: 262, min: 200, max: 560, share: 0.35, step: 16 },
  half: { text: "두 칸 너비", usual: 0.5, min: 0.25, max: 0.75, share: 1, step: 0.02 },
  ltree: { text: "왼쪽 칸 폴더 목록 너비", usual: 250, min: 180, max: 640, share: 0.6, step: 16 },
  rtree: { text: "오른쪽 칸 폴더 목록 너비", usual: 250, min: 180, max: 640, share: 0.6, step: 16 },
};
// For the style of what holds the parts.
export const widths = ({ tree, details, half, ltree, rtree }: Wide) => ({ "--tree": tree && `${tree}px`, "--ltree": ltree && `${ltree}px`, "--rtree": rtree && `${rtree}px`, "--details": details && `${details}px`, "--one": half && `${half}fr`, "--other": half && `${1 - half}fr` }) as React.CSSProperties;

// The line between two parts, which is taken to make them wider and narrower. Pressed twice: as at first. It stands in what holds the parts.
export default function Edge({ of }: { of: keyof Wide }) {
  const { wide, setWide } = useExplorer(), { text, usual, min, max, share, step } = PARTS[of], line = useRef<HTMLDivElement>(null), held = useRef<{ off: number; now: number; moved?: boolean }>(undefined), half = of === "half";
  const room = () => line.current!.closest<HTMLElement>("[data-parts]")!, rtl = () => document.documentElement.dir === "rtl";
  const most = () => (half ? max : Math.max(min, Math.min(max, room().clientWidth * share)));
  const fit = (to: number) => { const its = Math.max(min, Math.min(most(), to)); return half ? Math.round(its * 1000) / 1000 : Math.round(its); };
  // What it would be with the line at this place.
  const at = (x: number) => {
    const box = room(), all = box.getBoundingClientRect();
    if (!half) return (of !== "details") === rtl() ? all.right - x : x - all.left;
    const [one, other] = [...box.children].filter((its) => its.hasAttribute("data-ground")).map((its) => its.getBoundingClientRect()), from = Math.min(one.left, other.left), to = Math.max(one.right, other.right), gap = to - from - one.width - other.width, its = (x - from - gap / 2) / (to - from - gap);
    return rtl() ? 1 - its : its;
  };
  const place = () => { const r = line.current!.getBoundingClientRect(); return half ? r.left + r.width / 2 : rtl() ? r.right : r.left; };
  const now = () => at(place());
  const show = (to: number) => { for (const [name, value] of Object.entries(widths({ [of]: to }))) if (value) room().style.setProperty(name, value as string); };
  const leave = (keep: boolean) => {
    const its = held.current;
    held.current = undefined;
    delete document.documentElement.dataset.edge;
    if (!its?.moved) return;
    if (keep) setWide({ ...wide, [of]: its.now }); else if (wide[of]) show(wide[of]); else for (const name of Object.keys(widths({ [of]: usual }))) if (!(widths(wide) as Record<string, unknown>)[name]) room().style.removeProperty(name);
  };
  function key(e: React.KeyboardEvent) {
    if (e.key === "Escape" && held.current) return leave(false);
    const by = { ArrowLeft: -step, ArrowRight: step }[e.key], grows = rtl() !== (of === "details") ? -1 : 1;
    const to = by ? now() + by * grows : e.key === "Home" ? min : e.key === "End" ? max : undefined;
    if (to === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    setWide({ ...wide, [of]: fit(to) });
  }
  const shown = wide[of] ?? usual, hundred = (n: number) => Math.round(half ? n * 100 : n);
  return (
    <div ref={line} className={styles.edge} data-of={of} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={text} aria-valuenow={hundred(shown)} aria-valuemin={hundred(min)} aria-valuemax={hundred(max)} onKeyDown={key}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = { off: place() - e.clientX, now: fit(now()) };
        document.documentElement.dataset.edge = "";
      }}
      onPointerMove={(e) => { const its = held.current; if (its) { its.now = fit(at(e.clientX + its.off)); its.moved = true; show(its.now); } }}
      onPointerUp={() => leave(true)} onPointerCancel={() => leave(false)}
      onDoubleClick={() => setWide({ ...wide, [of]: undefined })} />
  );
}
