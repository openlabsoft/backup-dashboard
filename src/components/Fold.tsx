import styles from "./Fold.module.css";

// Opens and closes smoothly. What is folded away stays in the page but cannot be reached.
export default function Fold({ open, children, className = "" }: { open: boolean; children: React.ReactNode; className?: string }) {
  return <div className={`${styles.fold} ${open ? styles.open : ""} ${className}`} data-open={open} inert={!open}><div>{children}</div></div>;
}
