import type { Copying } from "@/lib/types";
import { deleting } from "./transfer-delete";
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
  transfers: Copying[];
  rule: "years" | "store"; sentence: string; name: string; value: string;
  busy: boolean; step: "" | "looks" | "goes"; blocked?: string; said?: string; problem?: string;
  sum?: { files: number; size: number | null };
  change: (value: string) => void; press: (button: HTMLButtonElement) => void; apply: () => void; close: () => void;
};

export default function CleanupAction({ transfers, rule, sentence, name, value, busy, step, blocked, said, problem, sum, change, press, apply, close }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const chosen = Math.max(1, Number(value) || 1), lacks = !may("delete");
  const stop = deleting(transfers), label = stop?.label ?? "확인";
  const title = sentence.replace(language === "ko" ? / *\{0\}/ : "{0}", (language === "ko" ? " " : "") + chosen);
  return (
    <div className={styles.line} ref={frame}>
      <div className={styles.action}>
        <InlineCount rule={rule} sentence={sentence} value={value} name={name} limit={999} disabled={busy || !!step} onChange={change} />
        <button type="button" aria-label={title} aria-haspopup="dialog" aria-expanded={!!sum}
          {...block(busy || step ? "진행 중" : lacks ? "삭제 권한 없음" : blocked, busy || !!step || blocked === "확인 중")} onClick={(e) => void press(e.currentTarget)} />
      </div>
      {said !== undefined && <span role="status">{said}</span>}
      {sum && <Bubble frame={frame} confirm={title} onClose={close}>
        <div className={styles.confirm} data-stop={stop ? true : undefined}>
          <p role="status"><b>{`${sum.files.toLocaleString(language)}개`}</b>{sum.size === null ? tr("확인 중") : bytes(sum.size)}</p>
          {stop && <p role="status">{stop.progress}</p>}
          {problem && <p role="alert">{problem}</p>}
          <div className={styles.acts}>
            <button type="button" {...buttonState(step === "goes" && "삭제 중", "busy")} onClick={close}>{stop ? "닫기" : "취소"}</button>
            <button type="button" className={base.primary} {...block(step === "goes" ? "삭제 중" : busy ? "진행 중" : lacks && "삭제 권한 없음", busy || !!step)} onClick={() => void apply()}><Steady of={[label, "삭제 중"]} now={step === "goes" ? "삭제 중" : label} /></button>
          </div>
        </div>
      </Bubble>}
    </div>
  );
}
