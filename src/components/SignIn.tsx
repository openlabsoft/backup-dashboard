import { useEffect, useState } from "react";
import { language } from "@/i18n";
import styles from "./Backups.module.css";
import { me } from "./me";
import Title from "./Title";

export async function ask<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(url, method === "GET" ? undefined : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }).catch(() => null);
  const answer = await r?.json().catch(() => null);
  if (!r?.ok) throw new Error(answer?.error ?? "프로그램에 연결할 수 없습니다.");
  return answer as T;
}
export const leave = () => void ask("/api/login", "DELETE").finally(() => location.reload());

type State = "look" | "in" | "out" | "first" | "join" | "wait";
const TELL: Partial<Record<State, string>> = {
  out: "로그인하면 이 기기에서 30일 동안 유지됩니다.",
  first: "처음 오셨네요. 먼저 관리자 아이디와 비밀번호를 정하세요.",
  join: "가입을 신청하면 관리자가 수락한 뒤에 들어올 수 있습니다.",
  wait: "가입을 신청했습니다. 관리자가 수락하면 들어올 수 있습니다.",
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
            {state === "first" && <label className={styles.toggle}><input type="checkbox" name="stay" defaultChecked />PC를 켤 때 저절로 켜기 (끄면 PC를 껐다 켰을 때 자동 백업이 되지 않습니다)</label>}
            {said && <p className={styles.alert} role="alert">{said}</p>}
            <button disabled={busy}>{busy ? "확인하는 중" : state === "first" ? "정하고 시작하기" : state === "join" ? "가입 신청" : "로그인"}</button>
          </form>
        )}
        {state === "out" && <button type="button" className={styles.quiet} onClick={() => go("join")}>회원 가입</button>}
        {(state === "join" || state === "wait") && <button type="button" className={styles.quiet} onClick={() => go("out")}>로그인으로 돌아가기</button>}
        {state === "out" && <p className={styles.soft}>관리자 비밀번호를 잊었으면 대시보드가 켜진 PC의 프로그램 폴더에서 reset-login.bat(맥과 리눅스는 reset-login.sh)를 실행하고 이 화면을 새로 고치세요.</p>}
      </section>
    </main>
  );
}
