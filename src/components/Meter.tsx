import type { RoomView } from "@/lib/types";
import { bytes } from "./format";
import styles from "./Meter.module.css";

// How full a place is, and how much the backups need there. Its line is there from the start, so that nothing moves once it is known.
export default function Meter({ room, original }: { room?: RoomView; original?: boolean }) {
  const { known, total, free, need, more, short, cards = 1 } = room ?? { known: false, total: null, free: null, need: null, more: 0, short: 0, cards: 1 };
  const left = total ? free! / total : 1;
  return (
    <span className={styles.meter} data-short={short || undefined}><span className={styles.line}>
      <span className={styles.bar} data-none={!total || undefined}><i style={{ width: `${total ? Math.max(1, (1 - left) * 100) : 0}%` }} /></span>
      <span className={styles.left}>{!room ? "\u00a0" : total ? `남은 용량 ${bytes(free!)} / 전체 ${bytes(total)}` : known ? "용량 한도 없음" : "남은 용량 확인 불가"}</span>
      <span className={styles.need}>
        {short > 0 && <b>{short === 2 ? "용량 부족" : "용량 얼마 안 남음"}</b>}
        <span>{original ? (room?.size === undefined ? "\u00a0" : `원본 용량 ${bytes(room.size)}`) : need === null ? "\u00a0" : more ? `약 ${bytes(more)} 더 필요` : `약 ${bytes(need)} 필요`}</span>{!original && need !== null && cards > 1 && <small>{`백업 카드 ${cards}개 합계`}</small>}
      </span>
    </span></span>
  );
}
