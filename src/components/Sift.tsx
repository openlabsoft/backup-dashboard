import { Sign } from "./Icon";
import styles from "./Sift.module.css";
import Steady from "./Steady";

export function FoldAll({ folded, onClick }: { folded: boolean; onClick: () => void }) {
  const action = folded ? "전체 펴기" : "전체 접기";
  return (
    <button type="button" aria-label={action} aria-pressed={folded} onClick={onClick}>
      <Sign of={folded ? "cards" : "lines"} />
      <span data-word="yes"><Steady of={["전체 접기", "전체 펴기"]} now={action} /></span>
    </button>
  );
}

type Toggle = { on: boolean; onChange: (on: boolean) => void };
// Size the shared row for both sets of translated labels, without adding inactive controls.
function Option({ toggle, name, icon }: { toggle?: Toggle; name: string; icon: React.ComponentProps<typeof Sign>["of"] }) {
  const content = <><Sign of={icon} /><span data-word="yes">{name}</span></>;
  if (!toggle) return <span className={styles.measure} aria-hidden="true">{content}</span>;
  return <label title={name}>
    <input type="checkbox" aria-label={name} checked={toggle.on} onChange={(e) => toggle.onChange(e.target.checked)} />
    {content}
  </label>;
}

export default function Sift({ on = false, brief, onChange, onBrief, schedule, summary, management, barRef }: { on?: boolean; summary?: Toggle; management?: Toggle & { disks?: boolean }; barRef?: React.Ref<HTMLDivElement>; brief?: boolean; schedule?: Toggle; onChange?: (on: boolean) => void; onBrief?: () => void }) {
  const sifts = !!onChange, name = management?.disks ? "파일 정리" : "파일 관리";
  return (
    <div ref={barRef} className={styles.sift} role="group" aria-label={onBrief ? "백업 카드 보기" : sifts ? "백업 파일" : "디스크"} data-sift="yes" data-fold-all={sifts || undefined}>
      {onChange && <label title="필터">
        <input type="checkbox" aria-label="필터" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8.500V20l-4-2v-5.500z" /></svg>
        <span data-word="yes">필터</span>
      </label>}
      {sifts && <Option toggle={schedule} name="백업 일정" icon="queue" />}
      {sifts && <Option toggle={summary} name="요약 보기" icon="stats" />}
      {(sifts || management) && <Option toggle={management} name={name} icon={management?.disks ? "disk" : "folder"} />}
      {onBrief && <FoldAll folded={!!brief} onClick={onBrief} />}
    </div>
  );
}
