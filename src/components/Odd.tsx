import { holdOf } from "@/lib/hold";
import type { JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { bytes, time } from "./format";
import { may } from "./me";
import { Caution } from "./Wrong";

// A backup was much smaller than usual, so nothing older is deleted: what was found, how much room is left meanwhile, and the button that ends it.
export default function Odd({ job, onAct }: { job: JobView; onAct: (method: string, what: string, body?: unknown) => void }) {
  const hold = holdOf(job);
  if (!hold) return null;
  const { sync, count, keep, free, more } = hold;
  const rows: [string, string, boolean?][] = [
    ["이번 용량", `${bytes(hold.size)} (${time(hold.at)})`, true],
    ["평소 용량", bytes(hold.usual)],
    [sync ? "지운 파일 처리" : "자동 삭제", "멈춤", true],
    ...(count !== undefined ? [["보관 중", `${count}개 (최대 ${keep}개)`] as [string, string]] : []),
    ...(free !== undefined ? [["남은 용량", more === undefined ? bytes(free) : more > 99 ? `${bytes(free)} (99개 넘게 더 저장 가능)` : `${bytes(free)} (약 ${more}개 더 저장 가능)`, more !== undefined && more < 3] as [string, string, boolean]] : []),
  ];
  return (
    <section className={`${styles.caution} ${styles.odd}`} role="status">
      <Caution />
      <div>
        <b>평소보다 용량이 크게 줄어듦</b>
        <dl>{rows.map(([name, value, mark]) => <div key={name}><dt>{name}</dt><dd data-mark={mark || undefined}>{value}</dd></div>)}</dl>
      </div>
      {may("edit") && <button type="button" onClick={() => onAct("POST", "/usual", { at: hold.at })}><span>정상이에요</span><small>{sync ? "지운 파일 처리 다시 시작" : "자동 삭제 다시 시작"}</small></button>}
    </section>
  );
}
