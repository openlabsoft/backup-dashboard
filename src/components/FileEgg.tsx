import { Marks, Shell } from "./Egg";
import { brief } from "./format";
import type { Egg } from "./files-of";
import shell from "./Eggs.module.css";
import styles from "./Files.module.css";

// The file view and Help share the shell, contents and badges.
type Picture = Pick<Egg, "shapes" | "drill" | "nth" | "fresh" | "size"> & React.ComponentProps<typeof Marks> & { big?: boolean };

export default function FileEgg({ shapes, places, drill, nth, fresh, size, big }: Picture) {
  return (
    <>
      <g className={big ? shell.egg : styles.body}>
        <Shell of={shapes} /><Marks places={places} />{size != null && <text className={shell.size} x="-1" y="10">{brief(size)}</text>}
        {nth > 0 && <g className={styles.nth}><circle className={shell.dot} cx="14" cy="16" r={4 + String(nth).length * 1.5} /><text className={shell.number} x="14" y="19">{nth}</text></g>}
      </g>
      {drill && drill !== "skipped" && <g className={styles.drill} data-r={drill}><circle cx="-12" cy="17" r="4.8" /><path d={drill === "ok" ? "M-14.2 17.2l1.6 1.6 2.9-3.3" : "M-13.8 15.2l3.6 3.6M-10.2 15.2l-3.6 3.6"} /></g>}
      {fresh && !big && <g><rect className={styles.new} x="-15" y="-21" width="22" height="10" rx="5" /><text className={styles.newer} x="-4" y="-13.4">NEW</text></g>}
    </>
  );
}
