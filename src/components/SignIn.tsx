import { useEffect, useState } from "react";
import { language } from "@/i18n";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { me } from "./me";
import Title from "./Title";

export const leave = () => void ask("/api/login", "DELETE").finally(() => location.reload());

type State = "look" | "in" | "out" | "first" | "join" | "wait";
const TELL: Partial<Record<State, string>> = {
  out: "로그인은 이 기기에서 30일 동안 유지",
  first: "관리자 아이디와 비밀번호 등록",
  join: "관리자가 가입 신청을 수락하면 로그인 가능",
  wait: "가입 신청 완료. 관리자가 수락하면 로그인 가능",
};

// The dashboard, or for who is not let in the way to that.
export default function SignIn({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>("look");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);

  async function look() {
    try {
      const a = await ask<{ first: boolean; me?: typeof me }>("/api/login");
      if (a.me) Object.assign(me, a.me);
      return a.me ? "in" : a.first ? "first" : "out";
    } catch {
      return "in"; // when it cannot be asked, the dashboard says so itself and tries again
    }
  }
  useEffect(() => {
    let left = false;
    void look().then((next) => { if (!left) setState(next); });
    return () => { left = true; };
  }, []);

  const go = (next: State) => { setSaid(""); setState(next); };
  async function enter(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setSaid("");
    try {
      const { stay, ...values } = Object.fromEntries(new FormData(form));
      const { waits } = await ask<{ waits?: boolean }>(state === "out" ? "/api/login" : "/api/signup", "POST", { ...values, language });
      me.stay = !!stay;
      setState(waits ? "wait" : await look());
    } catch (e) {
      setSaid((e as Error).message);
    }
    setBusy(false);
  }
  if (state === "in") return children;
  if (state === "look") return null;
  const makes = state === "first" || state === "join";
  return (
    <main className={`${styles.main} ${styles.door}`}>
      <section className={styles.form}>
        <Title />
        <p className={styles.soft} role="status">{TELL[state]}</p>
        {state !== "wait" && (
          <form onSubmit={enter} key={state}>
            <label>아이디<input name="name" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={40} required autoFocus /></label>
            <label>{makes ? "비밀번호 (8자 이상)" : "비밀번호"}<input name="password" type="password" autoComplete={makes ? "new-password" : "current-password"} minLength={makes ? 8 : undefined} required /></label>
            {makes && <label>비밀번호 한 번 더<input name="again" type="password" autoComplete="new-password" minLength={8} required /></label>}
            {state === "first" && <label className={styles.toggle}><input type="checkbox" name="stay" defaultChecked />PC를 켤 때 자동 시작 (끄면 PC를 껐다 켰을 때 자동 백업 안 됨)</label>}
            {said && <p className={styles.alert} role="alert">{said}</p>}
            <button disabled={busy}>{busy ? "확인하는 중" : state === "first" ? "정하고 시작하기" : state === "join" ? "가입 신청" : "로그인"}</button>
          </form>
        )}
        {state === "out" && <button type="button" className={styles.quiet} onClick={() => go("join")}>회원 가입</button>}
        {(state === "join" || state === "wait") && <button type="button" className={styles.quiet} onClick={() => go("out")}>로그인으로 돌아가기</button>}
        {state === "out" && <p className={styles.soft}>관리자 비밀번호 분실: 대시보드가 켜진 PC의 프로그램 폴더에서 reset-login.bat(맥과 리눅스는 reset-login.sh)를 실행한 뒤 새로 고침</p>}
      </section>
    </main>
  );
}
