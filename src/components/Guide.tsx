import { useState } from "react";
import { SHAPES } from "@/lib/file-kind";
import { Tiny } from "./Egg";
import FileEgg from "./FileEgg";
import { Sign } from "./Icon";
import Popup from "./Popup";
import Steady from "./Steady";
import type { TourName } from "./Tour";
import styles from "./Backups.module.css";
import own from "./Guide.module.css";

const START = [["add", "백업 추가"], ["settings", "설정"], ["try", "테스트"], ["run", "지금 백업"]] as const;

function Help({ onStart }: { onStart: () => void }) {
  return (
    <div className={own.guide}>
      <section>
        <h3>처음 시작</h3>
        <ol className={own.steps}>
          {START.map(([sign, name]) => <li key={sign}><Sign of={sign} />{name}</li>)}
        </ol>
      </section>
      <section>
        <h3>알</h3>
        <div className={own.shapes}>
          {SHAPES.map(([shape, name]) => <span key={shape}><Tiny of={shape} />{name}</span>)}
        </div>
        <div className={own.marks}>
          <svg width="56" height="66" viewBox="-19 -22 38 45" aria-hidden="true">
            <FileEgg shapes={["whole"]} places={[{ id: "local" }]} size={8 * 1024 ** 2} nth={1} fresh drill="ok" />
          </svg>
          <dl>
            <dt><span className={own.rank}>1</span></dt><dd>최근 순서</dd>
            <dt><span className={own.tick}>✓</span></dt><dd>복원 훈련 성공</dd>
            <dt>NEW</dt><dd>24시간 이내의 최신 백업</dd>
            <dt>DISK FULL</dt><dd>디스크 공간 부족</dd>
          </dl>
        </div>
      </section>
      <section>
        <h3>저장소</h3>
        <dl>
          <dt><Sign of="folder" />백업 저장소</dt><dd>백업이 저장되는 곳</dd>
          <dt><Sign of="copy" />복사 저장소</dt><dd>백업 파일을 한 번 더 두는 곳</dd>
        </dl>
      </section>
      <section>
        <h3>되살리기</h3>
        <div className={own.path}><Sign of="cards" />백업 카드<span aria-hidden="true">→</span><Sign of="restore" />복원 방법</div>
      </section>
      <footer><button type="button" className={styles.primary} onClick={onStart}><Sign of="run" />튜토리얼 보기</button></footer>
    </div>
  );
}

export default function Guide({ onTour }: { onTour: (names: TourName[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-tour="guide" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="help" /><Steady of={["사용법", "도움말"]} now="도움말" /></button>
      {open && (
        <Popup title="도움말" sign="help" onClose={() => setOpen(false)}>
          <Help onStart={() => { setOpen(false); onTour(["start", "card"]); }} />
        </Popup>
      )}
    </>
  );
}
