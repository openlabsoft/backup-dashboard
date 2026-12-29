import { useEffect, useState } from "react";
import type { Level, MemberView } from "@/lib/types";
import styles from "./Backups.module.css";
import { time } from "./format";
import { ask } from "./ask";
import Steady from "./Steady";

const LEVELS: [Level, string][] = [["view", "보기만"], ["edit", "설정까지"], ["delete", "삭제까지"]];

// Who may use the dashboard, and how much. `waiting` changes when someone wants to join.
export default function Members({ waiting }: { waiting: number }) {
  const [all, setAll] = useState<MemberView[] | null>(null);
  const [said, setSaid] = useState("");
  const [sure, setSure] = useState("");
  const [picked, setPicked] = useState<Record<string, Level>>({}); // for those who wait
  useEffect(() => {
    let left = false;
    ask<MemberView[]>("/api/members").then((m) => { if (!left) setAll(m); }, (e: Error) => { if (!left) setSaid(e.message); });
    return () => { left = true; };
  }, [waiting]);
  const run = (work: Promise<MemberView[]>) => { setSaid(""); setSure(""); work.then(setAll, (e: Error) => setSaid(e.message)); };
  const set = (id: string, level: Level) => run(ask(`/api/members/${id}`, "PUT", { level }));
  const remove = (id: string) => (sure === id ? run(ask(`/api/members/${id}`, "DELETE")) : setSure(id));

  if (!all) return <p className={styles.soft}>{said || "확인하는 중"}</p>;
  const row = (m: MemberView) => (
    <li key={m.id}>
      <b>{m.name}</b>
      {m.level === "admin" ? <span className={styles.soft}>관리자</span> : (
        <>
          <select aria-label={`${m.name} 권한`} value={m.waits ? picked[m.id] ?? "view" : m.level} onChange={(e) => (m.waits ? setPicked({ ...picked, [m.id]: e.target.value as Level }) : set(m.id, e.target.value as Level))}>
            {LEVELS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          {m.waits && <button type="button" onClick={() => set(m.id, picked[m.id] ?? "view")}>수락</button>}
          <button type="button" className={styles.quiet} onClick={() => remove(m.id)}><Steady of={[m.waits ? "거절" : "내보내기", "한 번 더 누르면 삭제"]} now={sure === m.id ? "한 번 더 누르면 삭제" : m.waits ? "거절" : "내보내기"} /></button>
        </>
      )}
      {m.waits && <time dateTime={m.at}>{time(m.at)}</time>}
    </li>
  );
  const asks = all.filter((m) => m.waits), rest = all.filter((m) => !m.waits);
  return (
    <>
      <div className={styles.group}>
        <h3>수락을 기다리는 사람</h3>
        {asks.length ? <ul className={styles.members}>{asks.map(row)}</ul> : <p className={styles.soft}>없음. 로그인 화면의 회원 가입으로 신청</p>}
      </div>
      <div className={styles.group}>
        <h3>회원</h3>
        <ul className={styles.members}>{rest.map(row)}</ul>
        <div className={styles.about}>
          <ul>
            <li>보기만: 백업 상태와 기록 보기</li>
            <li>설정까지: 백업 추가, 설정 변경, 지금 백업</li>
            <li>삭제까지: 백업 카드 삭제 포함</li>
            <li>회원, 대시보드 설정, 버전업은 관리자만 가능</li>
          </ul>
        </div>
      </div>
      {said && <p className={styles.failed} role="alert">{said}</p>}
    </>
  );
}
