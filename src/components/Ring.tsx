import styles from "./Ring.module.css";

// While a backup runs. Blue and violet, whatever the theme: that is not mistaken for anything that stands still. None of it takes room, so nothing moves when it comes or goes.
// Soft colours that flow through the inside of what it is in.
export const Flow = () => <i className={`${styles.fill} ${styles.box}`} aria-hidden="true" />;

// The same with a light that goes round the edge. `edge`: only that light.
export default function Ring({ wide, edge }: { wide?: boolean; edge?: boolean }) {
  const size = wide ? styles.wide : "";
  return <>{!edge && <i className={`${styles.fill} ${size}`} aria-hidden="true" />}<i className={`${styles.ring} ${size}`} aria-hidden="true" /></>;
}
