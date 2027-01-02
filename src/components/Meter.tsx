import { tr } from "@/i18n";
import type { RoomView } from "@/lib/types";
import { bytes } from "./format";
import styles from "./Meter.module.css";
import Tip from "./Tip";

// What is needed there, in brackets that are always closed. Where there is no room the words give way, never the number.
function Needs({ text, size }: { text: string; size: string }) {
  const at = text.indexOf(size), parts: [string, boolean][] = at < 0 ? [["(", false], [text, true], [")", false]] : [["(", false], [text.slice(0, at), true], [size, false], [text.slice(at + size.length), true], [")", false]];
  const shown = parts.filter(([part]) => part);
  return <span className={styles.brackets} data-keep style={{ gridTemplateColumns: shown.map(([, gives]) => (gives ? "minmax(0, max-content)" : "max-content")).join(" ") }}>{shown.map(([part, gives], i) => <span key={i} className={gives ? styles.gives : undefined} data-gap={(gives && part.endsWith(" ")) || undefined} data-apart={(gives && part.startsWith(" ")) || undefined}>{part.trim()}</span>)}</span>;
}

// How full a place is, and how much the backups need there, in one line. Its line is there from the start, so that nothing moves once it is known.
// never: nothing will be known of it.
export default function Meter({ room, never }: { room?: RoomView; never?: boolean }) {
  const { known, total, free, need, more, short } = room ?? { known: false, total: null, free: null, need: null, more: 0, short: 0 };
  const left = total ? free! / total : 1;
  const rest = !room ? "\u00a0" : total ? `남은 용량 ${bytes(free!)} / 전체 ${bytes(total)}` : known ? "용량 한도 없음" : "남은 용량 확인 불가";
  const size = bytes(more || need || 0), needs = need === null ? "" : tr(more ? `약 ${size} 더 필요` : `백업에 필요한 여유 공간 ${size}`);
  return (
    <span className={styles.meter} data-short={short || undefined}><span className={styles.line}>
      <span className={styles.bar} data-none={!total || undefined} data-never={never || undefined}><i style={{ width: `${total ? Math.max(1, (1 - left) * 100) : 0}%` }} /></span>
      <span className={styles.words}>
        <span className={styles.left}>{rest}</span>
        {short > 0 && <b>{short === 2 ? "용량 부족" : "용량 얼마 안 남음"}</b>}
        {needs && <Tip className={styles.need} head={rest} sub={needs}><Needs text={needs} size={size} /></Tip>}
      </span>
    </span></span>
  );
}
