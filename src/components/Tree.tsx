import { useCallback, useEffect, useRef, useState } from "react";
import { ask } from "./ask";
import Fold from "./Fold";
import { Sign } from "./Icon";
import styles from "./Tree.module.css";

export type Item = { name: string; path: string; folder: boolean };
export type Here = { at: string; up: string | null; items: Item[]; next?: string };

export function atEnd(element: HTMLElement | null, load: () => void) {
  if (!element) return;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    load();
  });
  observer.observe(element);
  return () => observer.disconnect();
}

export async function browsePage(path: string, files: boolean, word = "", previous?: Here): Promise<Here> {
  const page = await ask<Here>("/api/check/browse", "POST", { at: path, files, word, after: previous?.next });
  if (!previous) return page;
  const seen = new Set(previous.items.map((i) => i.path));
  return { ...page, items: previous.items.concat(page.items.filter((i) => !seen.has(i.path))) };
}

// As one folder is written in different ways: what was typed or saved can have other letters, or a stroke at its end.
export const keyOf = (path: string) => (/^[a-z]:|^\\\\/i.test(path) ? path.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase() : path.replace(/(?<=.)\/+$/, ""));
const ROW_HEIGHT = 34; // px, the height of a line in Tree.module.css

type Props = { at: string; above: string[]; files: boolean; round: number; onGo: (at: string) => void; onPick: (path: string) => void; onSaid: (text: string) => void; not?: (path: string) => string };

// The folders as a tree. `at` is the chosen one, `above` the folders it lies in: they are open when the tree is. round: read again when it changes. not: why one of them cannot be chosen.
export default function Tree({ at, above, files, round, onGo, onPick, onSaid, not }: Props) {
  const [inside, setInside] = useState<Record<string, Here>>({}); // by keyOf its path; "" is the PC
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [size] = useState(() => Math.max(1, Math.ceil(innerHeight / ROW_HEIGHT)));
  const box = useRef<HTMLDivElement>(null), chosen = useRef<HTMLButtonElement>(null);
  const loading = useRef(new Map<string, object>());
  const read = useCallback(async (path: string, wanted?: string, previous?: Here) => {
    const token = {}, key = keyOf(path), to = wanted && keyOf(wanted);
    if (previous && loading.current.has(key)) return;
    loading.current.set(key, token);
    try {
      let page = await browsePage(path, files, "", previous);
      while (to && page.next && !page.items.some((i) => keyOf(i.path) === to) && token === loading.current.get(key)) {
        page = await browsePage(path, files, "", page);
      }
      if (token === loading.current.get(key)) setInside((all) => ({ ...all, [key]: page }));
    } finally {
      if (token === loading.current.get(key)) loading.current.delete(key);
    }
  }, [files]);

  const way = JSON.stringify(["", ...above]), own = keyOf(at), over = above.map(keyOf);
  const [first] = useState(way), [shown, setShown] = useState(""); // shown: the way that is open by now
  useEffect(() => {
    let left = false;
    const paths = JSON.parse(way) as string[];
    void Promise.allSettled(paths.map((path, i) => read(path, paths[i + 1]))).then(() => { if (left) return;
      setOpen((all) => ({ ...all, ...Object.fromEntries(paths.map((p) => [keyOf(p), true])) }));
      setShown(way);
    });
    return () => { left = true; };
  }, [way, round, read]);
  // Only now it has its place. In the middle at first, so that what is around it is seen as well, and later no further than needed. The window itself stays where it is.
  useEffect(() => {
    const line = chosen.current?.getBoundingClientRect(), pane = box.current?.getBoundingClientRect();
    if (shown !== way || !line || !pane) return;
    const above = line.top - pane.top, below = line.bottom - pane.bottom;
    if (above < 0 || below > 0) box.current!.scrollTop += way === first ? (above + below) / 2 : above < 0 ? above : below;
  }, [shown, way, first]);

  async function flip(path: string) {
    const key = keyOf(path);
    if (!inside[key]) try { await read(path); } catch (e) { return onSaid((e as Error).message); }
    setOpen((all) => ({ ...all, [key]: !all[key] }));
  }
  const branch = (path: string, deep: number): React.ReactNode => {
    const here = inside[keyOf(path)], items = here?.items ?? [];
    const row = (i: Item) => { const key = keyOf(i.path), mine = key === own, no = not?.(i.path) || undefined; return (
      <li key={i.path} ref={here?.next && i === items.at(-1) && open[keyOf(path)] ? (node) => atEnd(node, () => void read(path, undefined, here).catch((e) => onSaid(e.message))) : undefined} role="treeitem" aria-selected={mine} aria-expanded={i.folder ? !!open[key] : undefined}>
        <div className={`${styles.line} ${mine ? styles.chosen : ""}`} style={{ paddingInlineStart: deep * 20 }}>
          {i.folder ? <button type="button" className={styles.flip} aria-label={`${i.name} ${open[key] ? "접기" : "펴기"}`} onClick={() => flip(i.path)}><Sign of="down" /></button> : <span className={styles.flip} />}
          <button type="button" ref={mine ? chosen : undefined} className={styles.name} aria-disabled={!!no || undefined} title={no} onClick={() => (i.folder ? onGo(i.path) : onPick(i.path))}><Sign of={i.folder ? "folder" : "log"} />{i.name}</button>
        </div>
        {/* What leads to the chosen one is open at once, or the line would have no place yet. */}
        {i.folder && inside[key] && open[key] !== undefined && <Fold open={open[key]} enter={!(way === first ? over : over.slice(0, -1)).includes(key)}>{branch(i.path, deep + 1)}</Fold>}
      </li>
    ); };
    if (!deep || items.length <= size) return <ul role={deep ? "group" : "tree"} aria-label={deep ? undefined : "폴더"}>{items.map(row)}</ul>;
    // Keep every button in tab order, but let the browser skip offscreen blocks of flat rows.
    return <div role="group">{Array.from({ length: Math.ceil(items.length / size) }, (_, index) => {
      const group = items.slice(index * size, (index + 1) * size);
      return <ul key={index} role="none" className={group.some((item) => inside[keyOf(item.path)]) ? undefined : styles.batch} style={{ containIntrinsicBlockSize: `${group.length * ROW_HEIGHT}px` }}>{group.map(row)}</ul>;
    })}</div>;
  };
  return <div ref={box} className={styles.tree} data-keep>{branch("", 0)}</div>;
}
