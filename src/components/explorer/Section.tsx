import { useState } from "react";
import { Sign } from "../Icon";
import styles from "./Home.module.css";
import type { Item } from "./Menu";
import { Glyph } from "./signs";
import { useExplorer } from "./state";

// In the menus of what folds.
export const foldItem = (open: boolean, turn: () => void): Item => ({ id: "fold", text: open ? "목록 접기" : "목록 펼치기", sign: open ? <Glyph of="right" /> : <Sign of="down" />, act: turn });

// A part of the start page or of the page with the disks. It folds, and stays as it was left.
const KEY = "explorer-folded";
const folded = (): string[] => { try { const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(all) ? all as string[] : []; } catch { return []; } };
export default function Section({ id, title, count, head, children }: { id: string; title: string; count?: number; head?: React.ReactNode; children: React.ReactNode }) {
  const { menus } = useExplorer(), [open, setOpen] = useState(() => !folded().includes(id));
  const turn = () => {
    try { localStorage.setItem(KEY, JSON.stringify([...folded().filter((one) => one !== id), ...(open ? [id] : [])])); } catch { /* until the page closes */ }
    setOpen(!open);
  };
  return (
    <section className={styles.section} aria-label={title}>
      <header onContextMenu={(e) => { if (!e.isDefaultPrevented()) menus.show(e, [foldItem(open, turn)], true); }}>
        {head ? <><button type="button" className={styles.fold} aria-expanded={open} aria-label={title} onClick={turn}><Sign of="down" /></button>{head}</> : (
          <button type="button" className={styles.fold} aria-expanded={open} onClick={turn}><Sign of="down" /><b>{title}</b>{!!count && <em>{`${count}개`}</em>}</button>
        )}
      </header>
      {open && children}
    </section>
  );
}
