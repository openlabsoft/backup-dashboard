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

const ROW_HEIGHT = 34; // px, the height of a line in Tree.module.css

type Props = { at: string; above: string[]; files: boolean; round: number; onGo: (at: string) => void; onPick: (path: string) => void; onSaid: (text: string) => void };

// The folders as a tree. `at` is the chosen one, `above` the folders it lies in: they are open when the tree is. round: read again when it changes.
export default function Tree({ at, above, files, round, onGo, onPick, onSaid }: Props) {
  const [inside, setInside] = useState<Record<string, Here>>({}); // by the path of the folder; "" is the PC
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [size] = useState(() => Math.max(1, Math.ceil(innerHeight / ROW_HEIGHT)));
  const chosen = useRef<HTMLButtonElement>(null);
  const loading = useRef(new Map<string, object>());
  const read = useCallback(async (path: string, wanted?: string, previous?: Here) => {
    const token = {};
    if (previous && loading.current.has(path)) return;
    loading.current.set(path, token);
    try {
      let page = await browsePage(path, files, "", previous);
      while (wanted && page.next && !page.items.some((i) => i.path === wanted) && token === loading.current.get(path)) {
        page = await browsePage(path, files, "", page);
      }
      if (token === loading.current.get(path)) setInside((all) => ({ ...all, [path]: page }));
    } finally {
      if (token === loading.current.get(path)) loading.current.delete(path);
    }
  }, [files]);

  const way = JSON.stringify(["", ...above]);
  useEffect(() => {
    let left = false;
    const paths = JSON.parse(way) as string[];
    void Promise.allSettled(paths.map((path, i) => read(path, paths[i + 1]))).then(() => { if (!left) setOpen((all) => ({ ...all, ...Object.fromEntries(paths.map((p) => [p, true])) })); });
    return () => { left = true; };
  }, [way, round, read]);
  const seen = !!inside[above.at(-2) ?? ""];
  useEffect(() => { if (seen) chosen.current?.scrollIntoView({ block: "nearest" }); }, [at, seen]);

  async function flip(path: string) {
    if (!inside[path]) try { await read(path); } catch (e) { return onSaid((e as Error).message); }
    setOpen((all) => ({ ...all, [path]: !all[path] }));
  }
  const branch = (path: string, deep: number): React.ReactNode => {
    const row = (i: Item) => (
      <li key={i.path} ref={inside[path]?.next && i === items.at(-1) && open[path] ? (node) => atEnd(node, () => void read(path, undefined, inside[path]).catch((e) => onSaid(e.message))) : undefined} role="treeitem" aria-selected={i.path === at} aria-expanded={i.folder ? !!open[i.path] : undefined}>
        <div className={`${styles.line} ${i.path === at ? styles.chosen : ""}`} style={{ paddingInlineStart: deep * 20 }}>
          {i.folder ? <button type="button" className={styles.flip} aria-label={`${i.name} ${open[i.path] ? "접기" : "펴기"}`} onClick={() => flip(i.path)}><Sign of="down" /></button> : <span className={styles.flip} />}
          <button type="button" ref={i.path === at ? chosen : undefined} className={styles.name} onClick={() => (i.folder ? onGo(i.path) : onPick(i.path))}><Sign of={i.folder ? "folder" : "log"} />{i.name}</button>
        </div>
        {i.folder && inside[i.path] && <Fold open={!!open[i.path]} enter={!above.includes(i.path)}>{branch(i.path, deep + 1)}</Fold>}
      </li>
    );
    const items = inside[path]?.items ?? [];
    if (!deep || items.length <= size) return <ul role={deep ? "group" : "tree"} aria-label={deep ? undefined : "폴더"}>{items.map(row)}</ul>;
    // Keep every button in tab order, but let the browser skip offscreen blocks of flat rows.
    return <div role="group">{Array.from({ length: Math.ceil(items.length / size) }, (_, index) => {
      const group = items.slice(index * size, (index + 1) * size);
      return <ul key={index} role="none" className={group.some((item) => inside[item.path]) ? undefined : styles.batch} style={{ containIntrinsicBlockSize: `${group.length * ROW_HEIGHT}px` }}>{group.map(row)}</ul>;
    })}</div>;
  };
  return <div className={styles.tree} data-keep>{branch("", 0)}</div>;
}
