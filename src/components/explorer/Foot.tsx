import { bytes } from "../format";
import styles from "./Explorer.module.css";
import type { Pane } from "./pane";
import { useExplorer } from "./state";
import { countWord, sumOf } from "./words";

// At the bottom: how much is here, how much of it is chosen, and the room that is left where it lies.
const NEAR = 0.9; // used: from there on the bar is red
export default function Foot({ pane, slim }: { pane: Pane; slim?: boolean }) {
  const { rootsOf } = useExplorer(), { page, chosen, spot } = pane;
  const roots = rootsOf(pane.pc)?.roots, top = page?.way[0]?.path;
  const room = spot.kind !== "folder" || !page ? undefined : roots?.stores.find((one) => one.path === page.store?.path) ?? roots?.drives.find((one) => one.path === top);
  const full = room?.total && room.free !== null ? 1 - room.free / room.total : undefined;
  return (
    <footer className={styles.foot}>
      {page && spot.kind === "folder" && <b>{page.next ? `${page.total}개` : page.entries.length ? [countWord(page.entries), sumOf(page.entries) && bytes(sumOf(page.entries))].filter(Boolean).join(", ") : "비어 있음"}</b>}
      {chosen.length > 0 && <span className={styles.chosen}>{sumOf(chosen) ? `${chosen.length}개 선택, ${bytes(sumOf(chosen))}` : `${chosen.length}개 선택`}</span>}
      <span className={styles.gap} />
      {page?.note && <span className={styles.note}>{page.note}</span>}
      {room && full !== undefined && <><span className={styles.bar} data-full={full >= NEAR || undefined}><i style={{ width: `${Math.max(1, full * 100)}%` }} /></span><span>{slim ? `${bytes(room.free!)} 남음` : `남은 용량 ${bytes(room.free!)} / 전체 ${bytes(room.total!)}`}</span></>}
    </footer>
  );
}
