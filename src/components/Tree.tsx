import { useCallback, useEffect, useRef, useState } from "react";
import { ask } from "./ask";
import Fold from "./Fold";
import { Sign } from "./Icon";
import styles from "./Tree.module.css";

export type Item = { name: string; path: string; folder: boolean };
export type Here = { at: string; up: string | null; items: Item[] };

type Props = { at: string; above: string[]; files: boolean; round: number; onGo: (at: string) => void; onPick: (path: string) => void; onSaid: (text: string) => void };

// The folders as a tree. `at` is the chosen one, `above` the folders it lies in: they are open when the tree is. round: read again when it changes.
export default function Tree({ at, above, files, round, onGo, onPick, onSaid }: Props) {
  const [inside, setInside] = useState<Record<string, Item[]>>({}); // by the path of the folder; "" is the PC
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const chosen = useRef<HTMLButtonElement>(null);
  const read = useCallback(async (path: string) => {
    const { items } = await ask<Here>("/api/check/browse", "POST", { at: path, files });
    setInside((all) => ({ ...all, [path]: items }));
  }, [files]);

  const way = JSON.stringify(["", ...above]);
  useEffect(() => {
    let left = false;
    const paths = JSON.parse(way) as string[];
    void Promise.allSettled(paths.map(read)).then(() => { if (!left) setOpen((all) => ({ ...all, ...Object.fromEntries(paths.map((p) => [p, true])) })); });
    return () => { left = true; };
  }, [way, round, read]);
  const seen = !!inside[above.at(-2) ?? ""];
  useEffect(() => { if (seen) chosen.current?.scrollIntoView({ block: "nearest" }); }, [at, seen]);

  async function flip(path: string) {
    if (!inside[path]) try { await read(path); } catch (e) { return onSaid((e as Error).message); }
    setOpen((all) => ({ ...all, [path]: !all[path] }));
  }
  const branch = (path: string, deep: number) => (
    <ul role={deep ? "group" : "tree"} aria-label={deep ? undefined : "폴더"}>
      {inside[path]?.map((i) => (
        <li key={i.path} role="treeitem" aria-selected={i.path === at} aria-expanded={i.folder ? !!open[i.path] : undefined}>
          <div className={`${styles.line} ${i.path === at ? styles.chosen : ""}`} style={{ paddingInlineStart: deep * 20 }}>
            {i.folder ? <button type="button" className={styles.flip} aria-label={`${i.name} ${open[i.path] ? "접기" : "펴기"}`} onClick={() => flip(i.path)}><Sign of="down" /></button> : <span className={styles.flip} />}
            <button type="button" ref={i.path === at ? chosen : undefined} className={styles.name} onClick={() => (i.folder ? onGo(i.path) : onPick(i.path))}><Sign of={i.folder ? "folder" : "log"} />{i.name}</button>
          </div>
          {i.folder && inside[i.path] && <Fold open={!!open[i.path]}>{branch(i.path, deep + 1)}</Fold>}
        </li>
      ))}
    </ul>
  );
  return <div className={styles.tree} data-keep>{branch("", 0)}</div>;
}
