import { Sign } from "./Icon";
import styles from "./Sift.module.css";
import Steady from "./Steady";

type Toggle = { on: boolean; onChange: (on: boolean) => void };
export default function Sift({ on = false, brief, onChange, onBrief, schedule, onAdd, summary, management, barRef }: { onAdd?: () => void; on?: boolean; summary?: Toggle; management?: Toggle & { disks?: boolean }; barRef?: React.Ref<HTMLDivElement>; brief?: boolean; schedule?: Toggle; onChange?: (on: boolean) => void; onBrief?: () => void }) {
  const sifts = !!onChange, name = management?.disks ? "파일 정리" : "파일 관리";
  return (
    <div ref={barRef} className={styles.sift} role="group" aria-label={onBrief || onAdd ? "백업 카드 보기" : sifts ? "백업 파일" : "디스크"} data-sift="yes">
      {onBrief && <button type="button" aria-label={brief ? "카드 펼치기" : "카드 접기"} aria-pressed={brief} title={brief ? "카드 펼치기" : "카드 접기"} onClick={onBrief}><Sign of={brief ? "cards" : "lines"} /><span data-word="yes"><Steady of={["카드 접기", "카드 펼치기"]} now={brief ? "카드 펼치기" : "카드 접기"} /></span></button>}
      {onChange && <label title="필터">
        <input type="checkbox" aria-label="필터" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8.500V20l-4-2v-5.500z" /></svg>
        <span data-word="yes">필터</span>
      </label>}
      {schedule && <label title="백업 일정">
        <input type="checkbox" aria-label="백업 일정" checked={schedule.on} onChange={(e) => schedule.onChange(e.target.checked)} />
        <Sign of="queue" />
        <span data-word="yes">백업 일정</span>
      </label>}
      {onAdd && <button type="button" data-tour="add" aria-label="백업 추가" title="백업 추가" aria-haspopup="dialog" onClick={onAdd}><Sign of="add" /><span data-word="yes">백업 추가</span></button>}
      {summary && <label title="요약 보기">
        <input type="checkbox" aria-label="요약 보기" checked={summary.on} onChange={(e) => summary.onChange(e.target.checked)} />
        <Sign of="stats" />
        <span data-word="yes">요약 보기</span>
      </label>}
      {management && <label title={name}>
        <input type="checkbox" aria-label={name} checked={management.on} onChange={(e) => management.onChange(e.target.checked)} />
        <Sign of={management.disks ? "disk" : "folder"} />
        <span data-word="yes">{name}</span>
      </label>}
    </div>
  );
}
