import { dayError, MAX_DAYS, validDays } from "@/lib/keep";
import { type FormEvent, type ReactNode, useRef } from "react";
import { language, tr } from "@/i18n";
import base from "./Backups.module.css";
import Bubble from "./Bubble";
import { block, buttonState, invalid as empty } from "./explain";
import { type Admin, type Room, roomText, SPARED } from "./cleanup-sums";
import InlineCount from "./InlineCount";
import { may } from "./me";
import Steady from "./Steady";
import styles from "./Tidy.module.css";

type Props = {
  inline?: boolean; resetToOne?: boolean; rule: "days" | "store" | "all"; sentence: string; name: string; value: string;
  busy: boolean; step: "" | "looks" | "goes"; waiting?: string; blocked?: string; said?: string; problem?: string;
  sum?: { files: number; spared?: number; stores?: number } & Room;
  kept?: number; // how many stay, as some are locked
  change: (value: string) => void; press: (button: HTMLButtonElement) => void; apply: (button: HTMLElement, admin?: Admin) => void; close: () => void;
  going?: { stop: (button: HTMLButtonElement) => void; leave: () => void }; // it goes on by itself, also when the bubble is closed
};

export default function CleanupAction({ inline, resetToOne, rule, sentence, name, value, busy, step, waiting, blocked, said, problem, sum, kept = 0, change, press, apply, close, going }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const invalid = rule === "days" && (!/^\d+$/.test(value) || !validDays(Number(value))) ? dayError : "";
  const chosen = rule === "days" ? value : Math.max(1, Number(value) || 1), lacks = !may("delete");
  const title = sentence.replace(language === "ko" ? / *\{0\}/ : "{0}", (language === "ko" ? " " : "") + chosen);
  const all = rule === "all" && !going, ok = useRef<HTMLButtonElement>(null);
  // Read from the fields when it is sent, and kept nowhere else. A wrong password is typed anew.
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { name, password } = Object.fromEntries(new FormData(e.currentTarget)) as Admin;
    (e.currentTarget.elements.namedItem("password") as HTMLInputElement).value = "";
    apply(ok.current!, { name, password });
  };
  const framed = (its: ReactNode) => (all ? <form className={styles.confirm} data-all autoComplete="off" onInvalidCapture={empty} onSubmit={send}>{its}</form> : <div className={styles.confirm}>{its}</div>);
  const confirmation = sum && framed(<>
      {all ? (
        <p role="status">{!!sum.stores && <span>{tr("저장소 {0}개").replace("{0}", sum.stores.toLocaleString(language))}</span>}<b>{tr("삭제 {0}개").replace("{0}", sum.files.toLocaleString(language))}</b><span>{kept ? tr("남음 {0}개").replace("{0}", kept.toLocaleString(language)) : "남음 0개"}</span><span>{tr("확보 {0}").replace("{0}", roomText(sum))}</span></p>
      ) : <p role="status">{going && <strong>삭제 중</strong>}<b>{`${sum.files.toLocaleString(language)}개`}</b>{going ? roomText(sum) : tr("확보 {0}").replace("{0}", roomText(sum))}</p>}
      {all && <p className={styles.warns}>가장 최근 백업도 삭제됨</p>}
      {all && <div className={styles.admin}>
        <label>관리자 아이디<input name="name" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={40} required readOnly={step === "goes"} /></label>
        <label>비밀번호<input name="password" type="password" autoComplete="new-password" maxLength={200} required readOnly={step === "goes"} /></label>
      </div>}
      {!inline && !going && !!sum.spared && <p className={styles.notes}>{SPARED}</p>}
      {problem && <p role="alert">{problem}</p>}
      <div className={styles.acts}>
        {going ? <><button type="button" onClick={(e) => going.stop(e.currentTarget)}>취소</button><button type="button" className={base.primary} onClick={going.leave}>닫기</button></>
        : <><button type="button" {...buttonState(step === "goes" && "삭제 중", "busy")} onClick={close}>취소</button>
        <button ref={ok} type={all ? "submit" : "button"} className={base.primary} {...block(step === "goes" ? "삭제 중" : busy ? "진행 중" : lacks ? "삭제 권한 없음" : invalid || waiting, busy || !!step || !!waiting)} onClick={all ? undefined : (e) => void apply(e.currentTarget)}><Steady of={["확인", "삭제 중"]} now={step === "goes" ? "삭제 중" : "확인"} /></button></>}
      </div>
  </>);
  return (
    <div className={styles.line} ref={frame}>
      <div className={styles.action}>
        {rule === "all" ? <span>{sentence}</span> : <InlineCount resetToOne={resetToOne} rule={rule} sentence={sentence} value={value} name={name} limit={rule === "days" ? MAX_DAYS : 999} disabled={busy || !!step} onChange={change} />}
        {rule === "days" && <small>{SPARED}</small>}
        <button type="button" aria-label={title} aria-haspopup={inline ? undefined : "dialog"} aria-expanded={!!sum}
          {...block(busy || step ? "진행 중" : lacks ? "삭제 권한 없음" : invalid || waiting || blocked, busy || !!step || !!waiting || blocked === "확인 중")} onClick={(e) => void press(e.currentTarget)} />
      </div>
      {said !== undefined && <span role="status">{said}</span>}
      {confirmation && (inline ? confirmation : <Bubble frame={frame} confirm={title} onClose={close}>{confirmation}</Bubble>)}
    </div>
  );
}
