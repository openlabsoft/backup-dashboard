import { type CSSProperties, Fragment, useRef, useState } from "react";
import type { Step } from "@/lib/steps";
import type { StepId } from "@/lib/types";
import { stepNumber } from "@/i18n";
import { took } from "./format";
import Bubble from "./Bubble";
import Fold from "./Fold";
import { Sign } from "./Icon";
import StepSign, { type Picture, signOf } from "./StepSigns";
import styles from "./Steps.module.css";

type Props = {
  list: Step[];
  at: number; // which one it is at or where it stopped; -1 while no backup runs
  stopped?: boolean;
  running?: boolean;
  trial?: boolean; // it stopped in a trial, where no server is off
  part?: number | null; // per cent of the step it is at, when that is known
  skipped?: StepId[]; // a trial: only a real backup does these
  where: (id: StepId) => string[]; // the folder or the service it works with
  detail: boolean; // with that in every box
  before?: Partial<Record<StepId, number>> | null; // how long they took the last time
  laps?: Partial<Record<StepId, number>>; // how long the finished ones took
};

const ONE_ROW = 7; // boxes; more than that stand in two rows

// One box, with its picture. percent: how far it is, when that is known; only: it is left out here; places: with what it works, in the box itself; facts: what its bubble tells, and without any it cannot be pressed.
export type Stop = { id: string; name: string; sign: Picture; percent?: number | null; state: "plain" | "later" | "done" | "now" | "stopped"; note: string; only?: boolean; places?: string[]; facts?: [string, React.ReactNode][] };
// Raised boxes side by side with an arrow from each to the next: a picture, the number, the name, and below it how far it is. How the order of a backup looks, and that of a restore.
export function Flow({ stops, detail = false, least = 1 }: { stops: Stop[]; detail?: boolean; least?: number }) {
  const wide = Math.max(least, stops.length > ONE_ROW ? Math.ceil(stops.length / 2) : stops.length);
  const [picked, pick] = useState<string | null>(null), nth = stops.findIndex((s) => s.id === picked), told = stops[nth]?.facts && stops[nth];
  const press = (id: string) => pick(picked === id ? null : id);
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div ref={frame} className={styles.frame} data-keep>
      <ol className={styles.flow} style={{ "--wide": wide } as CSSProperties}>
        {stops.map(({ id, name, sign, percent, state, note, only, places, facts }, i) => (
          <li key={id} data-end={(i + 1) % wide === 0 || undefined} style={{ "--i": i } as CSSProperties} className={`${styles[state]} ${only ? styles.only : ""}`} aria-current={state === "now" ? "step" : undefined}>
            <div className={`${styles.box} ${picked === id && facts ? styles.picked : ""}`} {...(facts && { role: "button", tabIndex: 0, "aria-expanded": picked === id, onClick: () => press(id), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); press(id); } } })}>
              <span className={styles.top}><span className={styles.sign}><StepSign of={sign} /></span><span className={styles.number} aria-label={stepNumber(i + 1)}>{i + 1}</span></span>
              <b>{name}</b>
              <span className={styles.note}>{(state === "done" || state === "stopped" || only) && <span className={styles.mark}>{only ? <i /> : <Sign of={state === "done" ? "check" : "close"} />}</span>}{note}</span>
              {typeof percent === "number" && <span className={styles.part}><i style={{ inlineSize: `${percent}%` }} /></span>}
              {places && <Fold open={detail} className={styles.places}>{places.map((one) => <span key={one} className={styles.where} title={one}>{one.split(/(?<=[\\/])/).map((piece, n) => <Fragment key={n}>{piece}<wbr /></Fragment>)}</span>)}</Fold>}
            </div>
          </li>
        ))}
      </ol>
      {told && <Bubble key={told.id} frame={frame} onClose={() => pick(null)}>
        <b>{nth + 1}단계{"\u2002"}{told.name}</b>
        <dl>{told.facts!.map(([name, value]) => <Fragment key={name}><dt>{name}</dt><dd>{value}</dd></Fragment>)}</dl>
      </Bubble>}
    </div>
  );
}
// With what a step works, and how long it took the last time.
export const factsOf = (where: string[], before = 0): [string, React.ReactNode][] => [...(where.length ? [["쓰는 곳", where.map((one) => <span key={one}>{one}</span>)] as [string, React.ReactNode]] : []), ...(before >= 1000 ? [["지난번 걸린 시간", took(before)] as [string, React.ReactNode]] : [])];

// The order of a backup, always on the card. Only how it looks is in here and in its styles:
// which steps there are comes from src/lib/steps.ts, where it is from the engine.
export default function Steps({ list, at, stopped = false, running = false, trial = false, part, laps, skipped, where, detail, before }: Props) {
  // A server that was switched off is switched on again, also after it went wrong in between.
  const place = (id: StepId) => list.findIndex((s) => s.id === id);
  const again = stopped && !trial && !skipped && place("off") >= 0 && at >= place("off") && at < place("on") ? place("on") : -1;
  return <Flow detail={detail} stops={list.map((step, i): Stop => {
    const state = i === again ? (running ? "now" : "done") : at < 0 ? "plain" : i > at ? "later" : i < at ? "done" : stopped ? "stopped" : "now";
    const only = !!skipped?.includes(step.id), time = laps?.[step.id] ?? 0, places = where(step.id);
    const note = i === again ? (running ? "다시 켜는 중" : "다시 켰음") : state === "plain" ? "" : state === "later" ? (stopped ? "하지 않음" : "기다림") : state === "stopped" ? ("여기서 멈춤") : state === "now" ? `하는 중${typeof part === "number" ? ` ${part}%` : ""}` : skipped ? (only ? "실제 백업 때만" : "확인함") : time >= 1000 ? `끝남 (${took(time)})` : "끝남";
    return { id: step.id, name: step.name, sign: signOf(step.id, step.away), percent: state === "now" && i !== again ? part : undefined, state, note, only: only && state === "done", places, facts: factsOf(places, before?.[step.id]) };
  })} />;
}