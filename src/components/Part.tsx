import styles from "./Backups.module.css";
import Fold from "./Fold";
import { Sign } from "./Icon";
import look from "./Part.module.css";

// A box that is folded with its title line. Folded, that one line says what is in it. What is typed in it stays.
// title: what stands at the start; brief: what the line says while it is folded; tools: at its end, and pressed for themselves.
type Its = { open: boolean; onOpen: (open: boolean) => void; title: React.ReactNode; brief?: React.ReactNode; tools?: React.ReactNode; children: React.ReactNode; className?: string } & React.HTMLAttributes<HTMLElement> & { [data: `data-${string}`]: string | boolean | undefined };
export default function Part({ open, onOpen, title, brief, tools, children, className = "", ...its }: Omit<Its, "title"> & { title: React.ReactNode }) {
  return (
    <section {...its} className={`${styles.extra} ${look.part} ${className}`} data-shut={!open || undefined}>
      <header onClick={(e) => { if (!(e.target as Element).closest("button, input, select, a, label, [popover]")) onOpen(!open); }}>
        <button type="button" className={look.turn} aria-expanded={open} aria-label={open ? "접기" : "펴기"} title={open ? "접기" : "펴기"} onClick={() => onOpen(!open)}><Sign of="down" /></button>
        {title}
        <div className={look.brief} aria-hidden={open}>{brief}</div>
        {tools}
      </header>
      <Fold open={open}><div className={look.inside} data-box>{children}</div></Fold>
    </section>
  );
}
