import styles from "./Ring.module.css";

// A plain line in the colour of the theme round something while a backup runs.
export const Edge = ({ wide }: { wide?: boolean }) => <i className={`${styles.edge} ${wide ? styles.wide : ""}`} aria-hidden="true" />;

// The same line round the picture of a card, with a soft crest that travels along it. It is always there, so that it can fade in and out.
export const Around = ({ on }: { on: boolean }) => <i className={styles.around} data-on={on || undefined} aria-hidden="true" />;
