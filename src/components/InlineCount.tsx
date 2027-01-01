import { useEffect, useRef } from "react";
import { language, tr } from "@/i18n";
import styles from "./InlineCount.module.css";

type Props = {
  rule: "days" | "years" | "store" | "records"; value: string; name: string; disabled: boolean;
  sentence?: string; resetToOne?: boolean; limit: number; error?: string; onChange: (value: string) => void;
};

export default function InlineCount({ rule, resetToOne, value, name, disabled, limit, error, onChange, sentence: action }: Props) {
  const input = useRef<HTMLInputElement>(null), previous = useRef(value);
  const step = (delta: number) => {
    const n = Number(value) || Number(previous.current);
    onChange(String(Math.min(limit, Math.max(1, n + delta))));
  };
  // A passive wheel handler would also scroll the page while changing the value.
  useEffect(() => {
    const box = input.current!;
    const wheel = (e: WheelEvent) => {
      if (box !== document.activeElement || disabled || e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      step(-Math.sign(e.deltaY));
    };
    box.addEventListener("wheel", wheel, { passive: false });
    return () => box.removeEventListener("wheel", wheel);
  });

  const pattern = rule === "years" ? "최근{0}년 것만 남기기" : rule === "store" ? "저장소별 최근{0}개만 남기기" : "최근{0}개만 남기기";
  const sentence = action ?? (value === "1" ? tr(pattern.replace("{0}", " 1")).replace("1", "{0}") : tr(pattern));
  const Wrapper = action ? "span" : "label";
  const [start, end] = sentence.split("{0}");
  const field = (
    <input ref={input} name={rule === "days" ? "retentionDays" : undefined} type="text" inputMode="numeric" autoComplete="off" aria-label={name} disabled={disabled}
      aria-invalid={error ? true : undefined} aria-describedby={error} value={value}
      style={rule === "days" ? { width: "100%", fontSize: value.length >= 5 ? "62%" : value.length === 4 ? "78%" : undefined } : { width: (Math.max(value.length, action ? 3 : 1)) + "ch" }}
      onFocus={(e) => {
        if (Number(value) > 0 && Number(value) <= limit) previous.current = value;
        e.currentTarget.select();
      }}
      onClick={(e) => e.currentTarget.select()}
      onChange={(e) => { if (rule === "days" || (resetToOne ? /^-?\d*$/ : /^\d*$/).test(e.target.value)) onChange(e.target.value); }}
      maxLength={limit === 999 ? 3 : undefined}
      onBlur={() => {
        if (rule === "days") return;
        const next = Number(value) > 0 ? String(Number(value)) : resetToOne ? "1" : previous.current;
        if (Number(next) <= limit) {
          previous.current = next;
          if (value !== next) onChange(next);
        }
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        step(e.key === "ArrowUp" ? 1 : -1);
      }} />
  );
  return (
    <Wrapper className={styles.sentence}>{start.trimEnd()}{" "}
      {rule === "days" ? <span className={styles.days}>{field}</span> : field}
      {language === "ko" ? "" : " "}{end.trimStart()}
    </Wrapper>
  );
}
