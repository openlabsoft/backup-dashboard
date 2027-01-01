import { dayError, MAX_DAYS, validDays } from "@/lib/keep";
import { useRef } from "react";
import { language, tr } from "@/i18n";
import base from "./Backups.module.css";
import Bubble from "./Bubble";
import { block, buttonState } from "./explain";
import { bytes } from "./format";
import InlineCount from "./InlineCount";
import { may } from "./me";
import Steady from "./Steady";
import styles from "./Tidy.module.css";

type Props = {
  inline?: boolean; resetToOne?: boolean; rule: "days" | "store" | "all"; sentence: string; name: string; value: string;
  busy: boolean; step: "" | "looks" | "goes"; waiting?: string; blocked?: string; said?: string; problem?: string;
  sum?: { files: number; size: number | null };
  change: (value: string) => void; press: (button: HTMLButtonElement) => void; apply: () => void; close: () => void;
  going?: { stop: (button: HTMLButtonElement) => void; leave: () => void }; // it goes on by itself, also when the bubble is closed
};

export default function CleanupAction({ inline, resetToOne, rule, sentence, name, value, busy, step, waiting, blocked, said, problem, sum, change, press, apply, close, going }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const invalid = rule === "days" && (!/^\d+$/.test(value) || !validDays(Number(value))) ? dayError : "";
  const chosen = rule === "days" ? value : Math.max(1, Number(value) || 1), lacks = !may("delete");
  const title = sentence.replace(language === "ko" ? / *\{0\}/ : "{0}", (language === "ko" ? " " : "") + chosen);
  const confirmation = sum && (
    <div className={styles.confirm}>
      {rule === "all" ? (
        <p role="status"><b>{tr("삭제 {0}개").replace("{0}", sum.files.toLocaleString(language))}</b><span>남음 0개</span></p>
      ) : <p role="status">{going && <strong>삭제 중</strong>}<b>{`${sum.files.toLocaleString(language)}개`}</b>{sum.size === null ? tr("확인 중") : bytes(sum.size)}</p>}
      {problem && <p role="alert">{problem}</p>}
      <div className={styles.acts}>
        {going ? <><button type="button" onClick={(e) => going.stop(e.currentTarget)}>취소</button><button type="button" className={base.primary} onClick={going.leave}>닫기</button></>
        : <><button type="button" {...buttonState(step === "goes" && "삭제 중", "busy")} onClick={close}>취소</button>
        <button type="button" className={base.primary} {...block(step === "goes" ? "삭제 중" : busy ? "진행 중" : lacks ? "삭제 권한 없음" : invalid || waiting, busy || !!step || !!waiting)} onClick={() => void apply()}><Steady of={["확인", "삭제 중"]} now={step === "goes" ? "삭제 중" : "확인"} /></button></>}
      </div>
    </div>
  );
  return (
    <div className={styles.line} ref={frame}>
      <div className={styles.action}>
        {rule === "all" ? <span>{sentence}</span> : <InlineCount resetToOne={resetToOne} rule={rule} sentence={sentence} value={value} name={name} limit={rule === "days" ? MAX_DAYS : 999} disabled={busy || !!step} onChange={change} />}
        <button type="button" aria-label={title} aria-haspopup={inline ? undefined : "dialog"} aria-expanded={!!sum}
          {...block(busy || step ? "진행 중" : lacks ? "삭제 권한 없음" : invalid || waiting || blocked, busy || !!step || !!waiting || blocked === "확인 중")} onClick={(e) => void press(e.currentTarget)} />
      </div>
      {said !== undefined && <span role="status">{said}</span>}
      {confirmation && (inline ? confirmation : <Bubble frame={frame} confirm={title} onClose={close}>{confirmation}</Bubble>)}
    </div>
  );
}
