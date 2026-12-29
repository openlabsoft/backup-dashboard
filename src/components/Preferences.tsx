import { useState } from "react";
import type { NotifyView } from "@/lib/types";
import Autostart from "./Autostart";
import styles from "./Backups.module.css";
import Language from "./Language";
import Notify, { unheard } from "./Notify";
import { may } from "./me";
import Members from "./Members";
import Popup from "./Popup";
import Reach from "./Reach";
import Themes from "./Themes";

const PARTS = [["start", "자동 시작", "admin"], ["notify", "알림", "admin"], ["members", "회원", "admin"], ["reach", "로그인", "view"], ["theme", "테마", "view"], ["language", "언어", "view"]] as const;

// The settings of the dashboard itself, all in one place. What belongs to one backup is on its card.
export default function Preferences({ notify, waiting }: { notify?: NotifyView; waiting: number }) {
  const [open, setOpen] = useState(false);
  const [part, setPart] = useState<(typeof PARTS)[number][0]>(may("admin") ? "start" : "reach");
  const silent = !!notify && unheard(notify);
  const mark = <span className={styles.gap} title="카카오톡이 연결되지 않았습니다.">!</span>;
  return (
    <>
      <button type="button" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => { if (waiting) setPart("members"); else if (silent) setPart("notify"); setOpen(true); }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
        대시보드 설정{waiting > 0 ? <span className={styles.gap} title="가입을 신청한 사람이 있습니다.">{waiting}</span> : silent && mark}
      </button>
      {open && (
        <Popup wide labelledBy="preferences-title" onClose={() => setOpen(false)}>
          <section className={styles.form}>
            <div className={styles.heading}>
              <h2 id="preferences-title">대시보드 설정</h2>
              <button type="button" onClick={() => setOpen(false)}>닫기</button>
            </div>
            <div className={styles.tabs} role="group" aria-label="설정 종류">
              {PARTS.filter(([, , level]) => may(level)).map(([id, name]) => <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(id)}>{name}{id === "notify" && silent && mark}{id === "members" && waiting > 0 && <span className={styles.gap}> {waiting}</span>}</button>)}
            </div>
            <div className={styles.part}>
              {/* Kept while another part is looked at, so that nothing typed is lost. */}
              {may("admin") && <div hidden={part !== "start"}><Autostart /></div>}
              {may("admin") && <div hidden={part !== "members"}><Members waiting={waiting} /></div>}
              <div hidden={part !== "notify"}>{notify && <Notify view={notify} />}</div>
              <div hidden={part !== "reach"}><Reach /></div>
              <div hidden={part !== "theme"}><Themes /></div>
              <div hidden={part !== "language"}><Language /></div>
            </div>
            <p className={styles.soft}>설치하거나 기능을 추가할 때는 클로드나 코덱스에게 시키세요. 프로그램 폴더의 README.md에 붙여 넣을 글이 있습니다.</p>
          </section>
        </Popup>
      )}
    </>
  );
}
