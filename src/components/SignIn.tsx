import { invalid, buttonState } from "./explain";
import { useEffect, useState } from "react";
import { language } from "@/i18n";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { me } from "./me";
import Title from "./Title";

export const leave = () => void ask("/api/login", "DELETE").finally(() => location.reload());

type State = "look" | "in" | "out" | "first" | "join" | "wait";
const TELL: Partial<Record<State, string>> = {
  first: "관리자 아이디와 비밀번호 등록",
  wait: "가입 신청 완료 (승인 대기 중)",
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
        {TELL[state] && <p className={styles.soft} role="status">{TELL[state]}</p>}
        {state !== "wait" && (
          <form onInvalidCapture={invalid} onSubmit={enter} key={state}>
            <label>아이디<input name="name" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={40} required autoFocus /></label>
            <label>비밀번호<input name="password" type="password" autoComplete={makes ? "new-password" : "current-password"} minLength={makes ? 8 : undefined} required /></label>
            {makes && <label>비밀번호 한 번 더<input name="again" type="password" autoComplete="new-password" minLength={8} required /></label>}
            {state === "first" && <label className={styles.toggle}><input type="checkbox" name="stay" defaultChecked />PC를 켤 때 자동 시작</label>}
            {said && <p className={styles.alert} role="alert">{said}</p>}
            <button {...buttonState(busy && "확인 중", "busy")}>{busy ? "확인하는 중" : state === "first" ? "정하고 시작하기" : state === "join" ? "가입 신청" : "로그인"}</button>
          </form>
        )}
        {state === "out" && <button type="button" className={styles.quiet} onClick={() => go("join")}>회원 가입</button>}
        {(state === "join" || state === "wait") && <button type="button" className={styles.quiet} onClick={() => go("out")}>로그인으로 돌아가기</button>}
      </section>
    </main>
  );
}
