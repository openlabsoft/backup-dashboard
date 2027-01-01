import styles from "./New.module.css";
import { travel } from "./travel";

const LASTS = 3000; // ms, as long as the line in New.module.css is there
const SEEN = 240; // px of it that have to be in the window

// Something was just added to a list, a store for example: where it is has to be seen. NEW stands beside its name until the settings are closed, and once a line round it goes on and off.
export const New = () => <span className={styles.new} data-new data-keep>NEW</span>;

// Goes to it only when it is out of sight, so that the button that was pressed stays where it is; the line comes when it is there.
export function arrive(box: HTMLElement | null | undefined) {
  if (!box) return;
  const { top, height } = box.getBoundingClientRect();
  const shine = () => {
    box.classList.add(styles.here);
    setTimeout(() => box.classList.remove(styles.here), LASTS);
  };
  if (top >= 0 && top + Math.min(height, SEEN) <= innerHeight) shine();
  else travel(box, shine);
}
