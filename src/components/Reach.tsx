import { invalid, explain, buttonState } from "./explain";
import { useEffect, useState } from "react";
import type { ReachView } from "@/lib/types";
import styles from "./Backups.module.css";
import { may, me } from "./me";
import { ask } from "./ask";
import { leave } from "./SignIn";

type Said = { text: string; good: boolean };
const Told = ({ said }: { said: Said | null }) => said && <p className={said.good ? styles.ok : styles.failed} role="status">{said.text}</p>;

// Opening the dashboard on other devices: for the administrator, at the PC itself.
function Others() {
  const [view, setView] = useState<ReachView | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let left = false;
    ask<ReachView>("/api/reach").then((v) => { if (!left) setView(v); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, []);
  async function flip(open: boolean) {
    setBusy(true);
    setSaid(null);
    try {
      setView(await ask<ReachView>("/api/reach", "PUT", { open }));
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
    setBusy(false);
  }
  return (
    <div className={styles.group}>
      <div className={styles.heading}>
        <h3>다른 PC나 폰에서도 열기</h3>
        <label className={styles.toggle} aria-live="polite">
          <input type="checkbox" role="switch" checked={!!view?.open} disabled={busy} onChange={(e) => !me.here ? explain(e.currentTarget, "대시보드가 켜진 PC에서만 변경 가능") : !view ? explain(e.currentTarget, "확인 중") : void flip(e.target.checked)} />
          {view?.open ? "열려 있음" : "이 PC에서만"}
        </label>
      </div>
      {view?.open && view.addresses.map((a) => <p key={a} className={styles.copy}>{a}</p>)}
          {!me.here && <p className={styles.soft}>대시보드가 켜진 PC에서만 변경 가능</p>}
      <Told said={said} />
    </div>
  );
}

export default function Reach() {
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setSaid(null);
    ask("/api/password", "PUT", Object.fromEntries(new FormData(form))).then(() => { form.reset(); setSaid({ text: "변경 완료. 다른 기기는 다시 로그인 필요", good: true }); }, (e: Error) => setSaid({ text: e.message, good: false })).finally(() => setBusy(false));
  };
  return (
    <>
      {may("admin") && <Others />}
      <div className={styles.group}>
        <div className={styles.heading}><h3>{me.name}</h3><button type="button" onClick={leave}>로그아웃</button></div>
        <form onInvalidCapture={invalid} onSubmit={save}>
          <div className={styles.across}>
          <label>지금 비밀번호<input name="now" type="password" autoComplete="current-password" required /></label>
          <label>새 비밀번호<input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
          <label>비밀번호 한 번 더<input name="again" type="password" autoComplete="new-password" minLength={8} required /></label>
          </div>
          <div className={styles.actions}><button {...buttonState(busy && "진행 중", "busy")}>비밀번호 바꾸기</button></div>
        </form>
        <Told said={said} />
      </div>
    </>
  );
}
