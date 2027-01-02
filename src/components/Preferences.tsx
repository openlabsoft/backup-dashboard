import Tip from "./Tip";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { chose, forget } from "@/i18n";
import type { NotifyView } from "@/lib/types";
import Autostart from "./Autostart";
import Stop from "./Stop";
import styles from "./Backups.module.css";
import Dev from "./Dev";
import Fixed from "./Fixed";
import Language from "./Language";
import Limits from "./Limits";
import PageWidth from "./PageWidth";
import Notify, { unheard } from "./Notify";
import { may } from "./me";
import Mcp from "./Mcp";
import Members from "./Members";
import Popup from "./Popup";
import Reach from "./Reach";
import Self from "./Self";
import Speed from "./Speed";
import Themes from "./Themes";
import ToriSetting from "./ToriSetting";

const PARTS = [["start", "시작, 중지", "admin"], ["self", "대시보드 백업 및 되살리기", "admin"], ["reach", "로그인", "view"], ["notify", "알림", "admin"], ["members", "회원", "admin"], ["limits", "개수 제한", "admin"], ["speed", "업로드 속도", "admin"], ["mcp", "MCP", "view"], ["width", "가로 폭", "view"], ["theme", "테마", "view"], ["language", "언어", "view"], ["fixed", "제한 사항", "admin"], ["dev", "개발자", "admin"]] as const;

// The settings of the dashboard itself, all in one place. What belongs to one backup is on its card.
export default function Preferences({ notify, waiting }: { notify?: NotifyView; waiting: number }) {
  const [open, setOpen] = useState(chose); // stays open when the language is changed
  const [part, setPart] = useState<(typeof PARTS)[number][0]>(() => (chose() ? "language" : may("admin") ? "start" : "reach"));
  const [seen, setSeen] = useState(false); // the part with the backup of the dashboard was opened
  const panel = useRef<HTMLDivElement>(null), tabs = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (panel.current) panel.current.scrollTop = 0; }, [part]);
  useLayoutEffect(() => { if (open) tabs.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "center" }); }, [part, open]);
  useEffect(forget, []);
  const silent = !!notify && unheard(notify);
  const mark = <Tip inside head="카카오톡 연결 안 됨" tone="failed" className={styles.gap}>!</Tip>;
  return (
    <>
      <button type="button" data-tour="prefs" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => { if (waiting) setPart("members"); else if (silent) setPart("notify"); setOpen(true); }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
        대시보드 설정{waiting > 0 ? <Tip inside head="가입 신청 있음" sub={String(waiting)} className={styles.gap}>{waiting}</Tip> : silent && mark}
      </button>
      {open && (
        <Popup wide fits title="대시보드 설정" sign="settings" onClose={() => setOpen(false)}>
            <div ref={tabs} className={`${styles.tabs} ${styles.line}`} role="group" aria-label="설정 종류">
              {PARTS.filter(([, , level]) => may(level)).map(([id, name]) => <button key={id} type="button" aria-pressed={part === id} onClick={() => { setPart(id); if (id === "self") setSeen(true); }}>{name}{id === "notify" && silent && mark}{id === "members" && waiting > 0 && <Tip inside head="가입 신청 있음" sub={String(waiting)} className={styles.gap}>{waiting}</Tip>}</button>)}
            </div>
            <div ref={panel} className={`${styles.part} ${styles.under}`}>
              {/* Kept while another part is looked at, so that nothing typed is lost. */}
              {may("admin") && <div hidden={part !== "start"}><Autostart /><Stop /></div>}
              {may("admin") && <div hidden={part !== "self"}>{(part === "self" || seen) && <Self />}</div>}
              {may("admin") && <div hidden={part !== "members"}><Members waiting={waiting} /></div>}
              {may("admin") && <div hidden={part !== "limits"}><Limits /></div>}
              {may("admin") && <div hidden={part !== "speed"}><Speed /></div>}
              <div hidden={part !== "notify"}>{notify && <Notify view={notify} />}</div>
              <div hidden={part !== "reach"}><Reach /></div>
              <div hidden={part !== "mcp"}>{part === "mcp" && <Mcp />}</div>
              <div hidden={part !== "width"}>{part === "width" && <PageWidth />}</div>
              <div hidden={part !== "theme"}><Themes /><ToriSetting shown={part === "theme"} /></div>
              <div hidden={part !== "language"}><Language /></div>
              {may("admin") && <div hidden={part !== "fixed"}><Fixed /></div>}
              {may("admin") && <div hidden={part !== "dev"}><Dev /></div>}
            </div>
        </Popup>
      )}
    </>
  );
}
