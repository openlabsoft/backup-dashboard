import { useEffect, useRef, useState } from "react";
import Arrow from "./Arrow";
import styles from "./Backups.module.css";
import Fold from "./Fold";
import { useFold, useUnfold } from "./folds";
import look from "./Part.module.css";

const PRESSED = "button, input, select, a, label, [popover]";
const press = (open: boolean, onOpen: (open: boolean) => void) => (e: React.MouseEvent) => { if (!(e.target as Element).closest(PRESSED)) onOpen(!open); };

// A box that is folded with its title line. Folded, that one line says what is in it. What is typed in it stays.
// arrow: only the arrow folds it, for its name is there to be pressed; title: what stands at the start; brief: what the line says while it is folded; tools: at its end before the arrow, and pressed for themselves.
type Its = { open: boolean; onOpen: (open: boolean, keep?: boolean) => void; title: React.ReactNode; brief?: React.ReactNode; tools?: React.ReactNode; arrow?: boolean; children: React.ReactNode } & { [data: `data-${string}`]: string | boolean | undefined };
export default function Part({ open, onOpen, title, brief, tools, arrow, children, ...its }: Its) {
  const box = useRef<HTMLElement>(null);
  useUnfold(box, () => { if (!open) onOpen(true, false); });
  return (
    <section ref={box} {...its} className={`${styles.extra} ${look.part}`} data-shut={!open || undefined} data-named={arrow}>
      <header onClick={arrow ? undefined : press(open, onOpen)}>
        {title}
        <div className={look.brief} aria-hidden={open} inert={open}>{brief}</div>
        {tools}
        <Arrow open={open} onTurn={() => onOpen(!open)} />
      </header>
      <Fold open={open}><div className={look.inside} data-box>{children}</div></Fold>
    </section>
  );
}

// One of the numbered parts of the settings. `id`: under which it is remembered; first: whether it starts open; must: it is open whatever was left; brief: what is in it, read from its fields as they are now.
type Big = { id: string; first: boolean; must?: boolean; title: React.ReactNode; brief: (value: (name: string) => string) => React.ReactNode[]; tools?: React.ReactNode; lead?: boolean; still?: boolean; children: React.ReactNode } & { [data: `data-${string}`]: string | boolean | undefined };
export function Numbered({ id, first, must, title, brief, tools, lead, still, children, ...its }: Big) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useFold(id, first, must);
  useUnfold(box, () => { if (!open) setOpen(true, false); });
  const [looks, look_] = useState(0); // what is typed is read when it is shown, so it is drawn anew then
  useEffect(() => { const first = requestAnimationFrame(() => look_((n) => n + 1)); return () => cancelAnimationFrame(first); }, []);
  // eslint-disable-next-line react-hooks/refs -- the fields keep what is typed themselves
  const said = looks ? brief((name) => box.current?.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value ?? "").filter(Boolean) : [];
  return (
    <div ref={box} {...its} className={`${styles.group} ${look.big} ${lead ? styles.lead : ""}`} data-shut={!open || undefined} onInput={() => setTimeout(() => look_((n) => n + 1))}>
      <div className={styles.heading} onClick={press(open, setOpen)}>
        <h3>{title}</h3>
        <div className={look.brief} aria-hidden={open}>{said.map((one, i) => <span key={i} data-keep>{one}</span>)}</div>
        {tools}
        <Arrow open={open} onTurn={() => setOpen(!open)} />
      </div>
      <Fold open={open}><div className={look.inside} data-box={!still || undefined}>{children}</div></Fold>
    </div>
  );
}

// Boxes in a list, of which some come and some go: the room between them is inside of what folds, so nothing jumps at the end.
export function Row({ gone, fresh, children }: { gone: boolean; fresh: boolean; children: React.ReactNode }) {
  return <Fold open={!gone} enter={fresh}><div className={look.row}>{children}</div></Fold>;
}
export const Rows = ({ children }: { children: React.ReactNode }) => <div className={look.rows}>{children}</div>;
