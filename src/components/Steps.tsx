import { type CSSProperties, Fragment, useState } from "react";
import type { Step } from "@/lib/steps";
import type { StepId } from "@/lib/types";
import { took } from "./format";
import Fold from "./Fold";
import styles from "./Steps.module.css";

type Props = {
  list: Step[];
  at: number; // which one it is at or where it stopped; -1 while no backup runs
  stopped?: boolean;
  running?: boolean;
  cancelled?: boolean;
  trial?: boolean; // it stopped in a trial, where no server is off
  part?: number | null; // per cent of the step it is at, when that is known
  skipped?: StepId[]; // a trial: only a real backup does these
  where: (id: StepId) => string[]; // the folder or the service it works with
  detail: boolean; // with that in every box
  before?: Partial<Record<StepId, number>> | null; // how long they took the last time
  laps?: Partial<Record<StepId, number>>; // how long the finished ones took
};

const ONE_ROW = 7; // boxes; more than that stand in two rows

// The order of a backup as boxes with arrows between them, always on the card. Only how it looks is in here and in its styles:
// which steps there are comes from src/lib/steps.ts, where it is from the engine.
export default function Steps({ list, at, stopped = false, running = false, cancelled = false, trial = false, part, laps, skipped, where, detail, before }: Props) {
  const wide = list.length > ONE_ROW ? Math.ceil(list.length / 2) : list.length;
  // A server that was switched off is switched on again, also after it went wrong in between.
  const place = (id: StepId) => list.findIndex((s) => s.id === id);
  const again = stopped && !trial && !skipped && place("off") >= 0 && at >= place("off") && at < place("on") ? place("on") : -1;
  const [picked, pick] = useState<StepId | null>(null);
  const [told, setTold] = useState<StepId>(list[0].id); // stays while it folds away
  const press = (id: StepId) => { setTold(id); pick(picked === id ? null : id); };
  const more = Math.max(0, place(told));
  return (
    <div className={styles.frame} data-keep>
      <ol className={styles.flow} style={{ "--wide": wide } as CSSProperties}>
        {list.map((step, i) => {
          const state = i === again ? (running ? "now" : "done") : at < 0 ? "plain" : i > at ? "later" : i < at ? "done" : stopped ? "stopped" : "now";
          const only = !!skipped?.includes(step.id);
          const time = laps?.[step.id] ?? 0;
          const note = i === again ? (running ? "다시 켜는 중" : "다시 켰음") : state === "plain" ? step.short : state === "later" ? (stopped ? "하지 않음" : "기다림") : state === "stopped" ? (cancelled ? "여기서 취소" : "여기서 멈춤") : state === "now" ? `하는 중${typeof part === "number" ? ` ${part}%` : ""}` : skipped ? (only ? "실제 백업 때만" : "확인함") : time >= 1000 ? `끝남 · ${took(time)}` : "끝남";
          return (
            <li key={step.id} className={`${styles[state]} ${only && state === "done" ? styles.only : ""}`} aria-current={state === "now" ? "step" : undefined}>
              <div className={`${styles.box} ${picked === step.id ? styles.picked : ""}`} role="button" tabIndex={0} aria-expanded={picked === step.id} onClick={() => press(step.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); press(step.id); } }}>
                <span className={styles.number}>{i + 1}단계</span>
                <b>{step.name}</b>
                <span className={styles.note}>{note}</span>
                <Fold open={detail} className={styles.places}>{where(step.id).map((one) => <span key={one} className={styles.where} title={one}>{one.split(/(?<=[\\/])/).map((piece, n) => <Fragment key={n}>{piece}<wbr /></Fragment>)}</span>)}</Fold>
              </div>
              {i < list.length - 1 && <svg className={styles.arrow} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 9h10V4l10 8-10 8v-5H2z" /></svg>}
            </li>
          );
        })}
      </ol>
      <Fold open={!!picked}>
        <div className={styles.more} role="status">
          <b>{more + 1}단계 · {list[more].name}</b>
          <p>{list[more].about}</p>
          <dl>
            {where(list[more].id).length > 0 && <><dt>쓰는 곳</dt><dd>{where(list[more].id).map((one) => <span key={one}>{one}</span>)}</dd></>}
            {(before?.[list[more].id] ?? 0) >= 1000 && <><dt>지난번 걸린 시간</dt><dd>{took(before![list[more].id]!)}</dd></>}
          </dl>
        </div>
      </Fold>
    </div>
  );
}
