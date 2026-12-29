import { useEffect, useState } from "react";
import { ask as request } from "./ask";
import { me } from "./me";
import styles from "./Backups.module.css";

export const TOLD = "backup-autostart"; // sent to the page with every answer, so that the notice outside the settings follows at once

export async function ask(on?: boolean) {
  const answer = await request<{ on: boolean; message?: string }>("/api/settings/autostart", on === undefined ? "GET" : "PUT", { on });
  window.dispatchEvent(new CustomEvent(TOLD, { detail: answer.on }));
  return answer;
}

// Whether the dashboard starts with the PC.
export default function Autostart() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  useEffect(() => {
    let left = false;
    ask().then((a) => { if (!left) setOn(a.on); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, []);

  async function change(next: boolean) {
    setBusy(true);
    setSaid(null);
    try {
      const a = await ask(next);
      setOn(a.on);
      setSaid({ text: a.message ?? "", good: true });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
    setBusy(false);
  }

  const pc = me.system === "windows";
  return (
    <div className={styles.group}>
      <div className={styles.heading}>
        <h3>PC를 켤 때 자동으로 켜기</h3>
        <label className={styles.toggle}>
          <input type="checkbox" role="switch" checked={!!on} disabled={on === null || busy} onChange={(e) => change(e.target.checked)} />
          자동 시작 {on === null ? "확인 중" : on ? "켜짐" : "꺼짐"}
        </label>
      </div>
      {on === false && !busy && <p className={styles.failed}>꺼짐. PC를 껐다 켜면 자동 백업도 안 됨</p>}
      <div className={styles.about}>
        {pc ? <p>PC가 켜질 때 대시보드 자동 시작. 윈도우 로그인 불필요</p> : <p>PC가 켜질 때 대시보드 자동 시작</p>}
        <ul>
          <li>대시보드가 켜진 뒤 1분 동안은 서버가 켜지는 시간으로 두고 백업을 시작하지 않음. 놓친 백업과 그 사이에 누른 지금 백업은 1분 뒤 시작</li>
          <li>대시보드가 꺼져 있으면 자동 백업 안 됨. 서버 PC는 켜 두는 것을 권장</li>
          {pc ? <><li>바꿀 때 윈도우 허용 창이 뜸. &quot;예&quot;를 눌러야 적용. 창이 안 보이면 작업 표시줄에서 깜빡이는 방패 모양에 있음</li>
          <li>자동 시작된 대시보드는 시스템 계정으로 실행. 다른 PC의 공유 폴더나 G: 같은 구글 드라이브 연결 드라이브는 못 쓸 수 있음</li></> : <li>지금 대시보드를 켠 계정으로 실행. 퍼포스나 Gitea처럼 서비스를 끄고 켜는 백업은 sudo로 켠 상태에서 등록 필요</li>}
        </ul>
      </div>
      {(busy || said) && <p className={busy ? styles.soft : said!.good ? styles.ok : styles.failed} role="status">{busy ? (pc ? "윈도우 허용 창에서 \"예\" 대기 중" : "등록 중") : said!.text}</p>}
    </div>
  );
}
