import styles from "./Ring.module.css";

// A plain line in the colour of the theme round something while a backup runs.
export const Edge = ({ wide }: { wide?: boolean }) => <i className={`${styles.edge} ${wide ? styles.wide : ""}`} aria-hidden="true" />;
