import { useRef, useState } from "react";
import { type Kind, type Level, liesOf, newestGood, type Row, safetyOf } from "@/lib/safety";
import type { JobView } from "@/lib/types";
import Bubble from "./Bubble";
import { time } from "./format";
import going from "./Going.module.css";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { useLodgers } from "./lodgers";
import { type Lines, stateOf } from "./Lying";
import { may } from "./me";
import styles from "./Safety.module.css";

// How safe the backups of a card are, as a small shield on it. A press tells what is missing and what to do about it.
const WORD: Record<Level, string> = { safe: "안전", fair: "보통", danger: "위험", unknown: "모름" };
const INSIDE: Record<Level, React.ReactNode> = { safe: <path d="m8.4 12 2.6 2.6 4.6-5" />, fair: <path d="M8.5 12h7" />, danger: <path d="M12 7.8v4.8M12 15.9v.1" />, unknown: <path d="M10 9.6a2.1 2.1 0 1 1 3.1 1.9c-.8.5-1.1.9-1.1 1.6M12 16v.1" /> };
const Shield = ({ level }: { level: Level }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 2.8 20 5.6v5.8c0 4.7-3.2 8.1-8 9.9-4.8-1.8-8-5.2-8-9.9V5.6z" />{INSIDE[level]}</svg>;

const ROWS: [Kind, string, "disk" | "pc" | "open"][] = [["disk", "다른 디스크", "disk"], ["pc", "다른 PC", "pc"], ["cloud", "클라우드", "open"]];
const SAYS = { yes: "있음", no: "없음", unknown: "모름" };
const MARK = { yes: <path d="M5 12.5l4.5 4.5L19 7.5" />, no: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />, unknown: <path d="M9 9a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.2-1.6 2.5M12 18v.1" /> };

// What is missing, and what to do.
function advice(level: Level, files: boolean): [string, string?] {
  if (level === "safe") return ["이 PC가 고장 나도 백업이 남음"];
  if (level === "fair") return ["이 PC가 통째로 고장 나거나 없어지면 백업도 사라짐", "다른 PC나 클라우드에도 저장하면 안전"];
  if (level === "unknown") return ["원본과 백업이 같은 디스크인지 알 수 없음", "다른 PC나 클라우드에도 저장하면 안전"];
  return files ? ["원본과 백업이 같은 디스크에 있어 그 디스크가 고장 나면 둘 다 사라짐", "다른 디스크나 클라우드에도 저장 필요"] : ["남아 있는 백업 파일 없음", "백업 성공 필요"];
}

function useSafety(job: JobView, lines: Lines) {
  const { all, unknown } = useLodgers(job, stateOf(job), lines.known), { found, gaps: own } = liesOf(job, (id) => newestGood(lines.by.get(id)?.eggs ?? [])), gaps = new Set<Kind>(unknown ? [...own, "pc"] : own);
  for (const one of all) found.push({ title: [one.pc, one.title].join(" "), at: one.at, ...(one.cloud ? { cloud: true } : { sits: "away" }) });
  if (!lines.by.size) { gaps.add("disk"); gaps.add("cloud"); } // a PC with an older version
  return safetyOf(found, gaps);
}

function Line({ name, sign, row: { state, at } }: { name: string; sign: "disk" | "pc" | "open"; row: Row }) {
  return (
    <li data-state={state}>
      {sign === "open" ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M7 18.5a4.5 4.5 0 0 1-.6-8.95 5.8 5.8 0 0 1 11.2-.35A4.7 4.7 0 0 1 17.2 18.5z" /></svg> : <Sign of={sign} />}
      <b>{name}</b>
      <span>{at.slice(0, 3).map((one) => <small key={one.title}><span>{one.title}</span>{one.at && <time dateTime={one.at}>{time(one.at)}</time>}</small>)}{at.length > 3 && <small>{`+${at.length - 3}`}</small>}</span>
      <em><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{MARK[state]}</svg>{SAYS[state]}</em>
    </li>
  );
}

export default function Safety({ job, lines, alone, onSettings }: { alone: boolean; job: JobView; lines: Lines; onSettings: () => void }) {
  const [open, setOpen] = useState(false), frame = useRef<HTMLSpanElement>(null), { level, rows, files } = useSafety(job, lines);
  if (job.draft) return null;
  const [lack, todo] = advice(level, files);
  return (
    <span ref={frame} className={styles.safety} data-level={level} data-wait={!lines.known || undefined} data-alone={alone || undefined}>
      <button type="button" aria-expanded={open} aria-label={`안전 점수 ${WORD[level]}`} title="안전 점수" onClick={() => setOpen(!open)}><Shield level={level} /><span>{WORD[level]}</span></button>
      {open && <Bubble info frame={frame} onClose={() => setOpen(false)}>
        <div className={`${going.about} ${styles.about}`} data-level={level}>
          <header><span><Shield level={level} /></span><b>{nameOf(job)}</b><small>안전 점수</small><strong>{WORD[level]}</strong></header>
          <ul>{ROWS.map(([kind, name, sign]) => <Line key={kind} name={name} sign={sign} row={rows[kind]} />)}</ul>
          <p><b>{lack}</b>{todo && <span>{todo}</span>}</p>
          {todo && files && may("edit") && <footer className={going.right}><button type="button" onClick={() => { setOpen(false); onSettings(); }}><Sign of="settings" />설정</button></footer>}
        </div>
      </Bubble>}
    </span>
  );
}
