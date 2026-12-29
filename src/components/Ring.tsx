import styles from "./Ring.module.css";

// A light that goes round the edge of what it is in, and the same colours faintly over the inside, while a backup runs. It takes no room: nothing moves when it comes or goes.
export default function Ring({ wide }: { wide?: boolean }) {
  return <><i className={wide ? `${styles.fill} ${styles.wide}` : styles.fill} aria-hidden="true" /><i className={wide ? `${styles.ring} ${styles.wide}` : styles.ring} aria-hidden="true" /></>;
}
