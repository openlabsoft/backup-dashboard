import type { ExploreCard, ExploreEntry } from "@/lib/explore-types";
import carry from "../Carry.module.css";
import { bytes } from "../format";
import { SAME } from "../lines-of";
import styles from "./Acts.module.css";
import Picture from "./Picture";

// The parts of the windows that ask: what it is about, the cards that it touches, and what stays behind and why.
// count, size: of the files that are in it; until they are known, what the lines say.
export function What({ entries, count, size }: { entries: ExploreEntry[]; count?: number; size?: number }) {
  const [{ name }] = entries, all = size ?? entries.reduce((n, one) => n + (one.bytes ?? 0), 0);
  return (
    <div className={styles.what}>
      <i>{entries.slice(0, 3).map((one) => <Picture key={one.path} of={one} size={38} />)}</i>
      <p><b data-keep title={name}>{name}</b>{entries.length > 1 && <span>{`외 ${entries.length - 1}개`}</span>}<small>{`${count ?? entries.length}개, ${bytes(all)}`}</small></p>
    </div>
  );
}
export const Cards = ({ of }: { of: ExploreCard[] }) => of.length > 0 && <div className={styles.cards}><span>이 폴더를 쓰는 백업 카드</span><b data-keep>{of.map((one) => one.name).join(", ")}</b></div>;
// A store whose folder goes: it stays one, and the next backup makes the folder again.
export const Kept = ({ of }: { of: string[] }) => <div className={styles.cards}><span>등록된 저장소</span><b data-keep>{of.join(", ")}</b><span>등록은 유지, 다음 백업 때 폴더를 다시 만듦</span></div>;
// Moved out of the stores. alone: the cards that have no other backup in any store.
export const Loses = ({ alone }: { alone: string[] }) => <div className={styles.cards} data-alone={alone.length > 0 || undefined}><span>{alone.length ? "이동하면 저장소에 백업이 하나도 안 남는 카드" : "이동하면 백업 카드에서 사라짐"}</span>{alone.length > 0 && <b data-keep>{alone.join(", ")}</b>}<small>저장소 밖의 파일은 복원 방법, 최대 개수, 자동 삭제에 들어가지 않음</small></div>;
export const Left = ({ whys }: { whys: string[] }) => whys.length > 0 && <dl className={carry.left}>{[...Map.groupBy(whys, (why) => why)].map(([why, its]) => <div key={why}><dt>{why === SAME ? "지금 위치" : why}</dt><dd>{`${its.length}개 제외`}</dd></div>)}</dl>;
