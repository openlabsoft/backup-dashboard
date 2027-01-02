import Age from "./Age";
import { EggNumber } from "./EggFlow";
import { Lock, Marked, Marks, Shell, Stored } from "./Egg";
import { brief } from "./format";
import type { Look } from "@/lib/types";
import type { Egg } from "./files-of";
import shell from "./Eggs.module.css";
import styles from "./Files.module.css";

// The file view and Help share the shell, contents and badges.
type Picture = Pick<Egg, "shapes" | "drill" | "nth" | "fresh" | "size"> & React.ComponentProps<typeof Marks> & { at?: string; big?: boolean; id?: string; locked?: boolean; stored?: boolean; look?: Look; small?: boolean }; // locked: it can be neither moved nor copied now; look: what somebody put on it

export default function FileEgg({ id, at, shapes, places, drill, nth, fresh, size, big, locked, stored, look, small }: Picture) {
  return (
    <>
      <g className={big ? shell.egg : styles.body}>
        <Shell of={shapes} /><Marks places={places} />{size != null && <text className={shell.size} x="-1" y="10">{brief(size)}</text>}
        <Age at={at} small={small} />
        {nth > 0 && <EggNumber id={id} nth={nth} />}
        {locked && <Lock over={look} />}
        {look && <Marked {...look} />}
        {stored && <Stored />}
      </g>
      {drill && drill !== "skipped" && <g className={styles.drill} data-r={drill} transform="translate(25.2 -17)"><circle cx="-12" cy="17" r="4.8" /><path d={drill === "ok" ? "M-14.2 17.2l1.6 1.6 2.9-3.3" : "M-13.8 15.2l3.6 3.6M-10.2 15.2l-3.6 3.6"} /></g>}
      {fresh && !big && <g><rect className={styles.new} x="-15" y="-21" width="22" height="10" rx="5" /><text className={styles.newer} x="-4" y="-13.4">NEW</text></g>}
    </>
  );
}
