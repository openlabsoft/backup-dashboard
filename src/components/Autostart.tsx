import { useEffect, useState } from "react";
import { me } from "./me";
import styles from "./Backups.module.css";

export const TOLD = "backup-autostart"; // sent to the page with every answer, so that the notice outside the settings follows at once

export async function ask(on?: boolean) {
  const r = await fetch("/api/settings/autostart", on === undefined ? undefined : { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ on }) });
  const answer = await r.json().catch(() => null);
  if (!r.ok) throw new Error(answer?.error ?? "처리하지 못했습니다.");
  window.dispatchEvent(new CustomEvent(TOLD, { detail: answer.on }));
  return answer as { on: boolean; message?: string };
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
      {on === false && !busy && <p className={styles.failed}>꺼져 있어서 PC를 껐다 켜면 자동 백업도 되지 않습니다.</p>}
      <div className={styles.about}>
        {pc ? <p>켜 두면 PC가 켜질 때 대시보드가 바로 저절로 켜집니다. 윈도우에 로그인하지 않아도 됩니다.</p> : <p>켜 두면 PC가 켜질 때 대시보드가 저절로 켜집니다.</p>}
        <ul>
          <li>대시보드가 켜지고 1분 동안은 서버가 다 켜지기를 기다리느라 백업을 시작하지 않습니다. 카드에 남은 시간이 보입니다. 꺼져 있는 동안 놓친 백업과 그 사이에 누른 지금 백업은 1분이 지나면 시작합니다.</li>
          <li>대시보드가 꺼져 있으면 자동 백업도 되지 않으니, 서버 PC에서는 켜 두는 것이 좋습니다.</li>
          {pc ? <><li>바꿀 때 윈도우가 허용할지 묻습니다. &quot;예&quot;를 누르세요. 창이 안 보이면 작업 표시줄에서 깜빡이는 방패 모양을 누르세요.</li>
          <li>저절로 켜진 대시보드는 시스템 계정으로 돌아서 다른 PC의 공유 폴더나 G: 같은 구글 드라이브 연결 드라이브는 쓰지 못할 수 있습니다.</li></> : <li>지금 대시보드를 켠 계정으로 켜집니다. 퍼포스나 Gitea처럼 서비스를 끄고 켜는 백업은 sudo로 켠 다음 여기서 등록하세요.</li>}
        </ul>
      </div>
      {(busy || said) && <p className={busy ? styles.soft : said!.good ? styles.ok : styles.failed} role="status">{busy ? (pc ? "윈도우의 허용 창에서 \"예\"를 누르세요." : "등록하는 중입니다.") : said!.text}</p>}
    </div>
  );
}
