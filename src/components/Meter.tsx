import { tr } from "@/i18n";
import type { RoomView } from "@/lib/types";
import { bytes } from "./format";
import styles from "./Meter.module.css";
import Tip from "./Tip";

// How full a place is, and how much the backups need there, in one line. Its line is there from the start, so that nothing moves once it is known.
// never: nothing will be known of it.
export default function Meter({ room, original, never }: { room?: RoomView; original?: boolean; never?: boolean }) {
  const { known, total, free, need, more, short } = room ?? { known: false, total: null, free: null, need: null, more: 0, short: 0 };
  const left = total ? free! / total : 1;
  const rest = !room ? "\u00a0" : total ? `남은 용량 ${bytes(free!)} / 전체 ${bytes(total)}` : known ? "용량 한도 없음" : "남은 용량 확인 불가";
  const needs = original || need === null ? "" : tr(more ? `약 ${bytes(more)} 더 필요` : `백업에 필요한 여유 공간 ${bytes(need)}`);
  return (
    <span className={styles.meter} data-short={short || undefined}><span className={styles.line} data-original={original || undefined}>
      <span className={styles.bar} data-none={!total || undefined} data-never={never || undefined}><i style={{ width: `${total ? Math.max(1, (1 - left) * 100) : 0}%` }} /></span>
      <span className={styles.words}>
        <span className={styles.left}>{rest}</span>
        {short > 0 && <b>{short === 2 ? "용량 부족" : "용량 얼마 안 남음"}</b>}
        {needs && <Tip className={styles.need} head={rest} sub={needs}>{`(${needs})`}</Tip>}
      </span>
      {original && <span className={styles.original}>{room?.size === undefined ? "\u00a0" : `원본 용량 ${bytes(room.size)}`}</span>}
    </span></span>
  );
}
