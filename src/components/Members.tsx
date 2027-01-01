import { useEffect, useRef, useState } from "react";
import type { Level, MemberView } from "@/lib/types";
import styles from "./Backups.module.css";
import { time } from "./format";
import { ask } from "./ask";
import PageNumbers from "./PageNumbers";
import Steady from "./Steady";
import { useOthers } from "./virtual-line";

const PER_PAGE = 10;
const LEVELS: [Level, string][] = [["view", "보기만"], ["edit", "설정까지"], ["delete", "삭제까지"]];

function MemberList({ people, row }: { people: MemberView[]; row: (m: MemberView) => React.ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const [page, setPage] = useState(1);
  const [height, setHeight] = useState<number>();
  const pages = Math.max(1, Math.ceil(people.length / PER_PAGE));
  const current = Math.min(page, pages);
  if (current !== page) setPage(current);
  const turn = (next: number) => {
    if (next === current) return;
    if (list.current && height === undefined) setHeight(list.current.getBoundingClientRect().height);
    setPage(next);
  };
  return (
    <>
      <ul ref={list} className={styles.members} style={pages > 1 ? {
        height, alignContent: "start", overflowY: "auto",
        gridTemplateRows: people[0].waits ? undefined : `repeat(${PER_PAGE}, minmax(max-content, 1fr))`,
      } : undefined}>
        {people.slice((current - 1) * PER_PAGE, current * PER_PAGE).map(row)}
      </ul>
      <PageNumbers page={current} pages={pages} onPage={turn} />
    </>
  );
}

// Who may use the dashboard, and how much. `waiting` changes when someone wants to join.
export default function Members({ waiting }: { waiting: number }) {
  const [real, setAll] = useState<MemberView[] | null>(null);
  const virtual = useOthers<MemberView>("members"), isVirtual = (id: string) => virtual.some((m) => m.id === id);
  const all = real && [...real, ...virtual];
  const [said, setSaid] = useState("");
  const [sure, setSure] = useState("");
  const [picked, setPicked] = useState<Record<string, Level>>({}); // for those who wait
  useEffect(() => {
    let left = false;
    ask<MemberView[]>("/api/members").then((m) => { if (!left) setAll(m); }, (e: Error) => { if (!left) setSaid(e.message); });
    return () => { left = true; };
  }, [waiting]);
  // The virtual ones come anew by themselves.
  const run = (id: string, work: Promise<MemberView[]>) => { const own = isVirtual(id); setSaid(""); setSure(""); work.then((now) => { if (!own) setAll(now); }, (e: Error) => setSaid(e.message)); };
  const set = (id: string, level: Level) => run(id, ask(`/api/members/${id}`, "PUT", { level }));
  const remove = (id: string) => (sure === id ? run(id, ask(`/api/members/${id}`, "DELETE")) : setSure(id));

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
  const asks = all.filter((m) => m.waits), rest = all.filter((m) => !m.waits).sort((a, b) => Number(b.level === "admin") - Number(a.level === "admin"));
  return (
    <>
      <div className={styles.group}>
        <h3>수락을 기다리는 사람</h3>
        {asks.length ? <MemberList people={asks} row={row} /> : <p className={styles.soft}>없음</p>}
      </div>
      <div className={styles.group}>
        <h3>회원</h3>
        <MemberList people={rest} row={row} />
      </div>
      {said && <p className={styles.failed} role="alert">{said}</p>}
    </>
  );
}
