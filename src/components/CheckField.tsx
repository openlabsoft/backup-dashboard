import { useId, useRef, useState } from "react";
import type { CheckUse, JobType } from "@/lib/types";
import Caption from "./Caption";
import { check } from "./check";
import styles from "./Backups.module.css";

type Props = {
  text: string;
  example: string;
  use: CheckUse;
  job?: string; // id, for the checks that need the saved connection to Google
  type?: JobType; // for "remote", which tests the whole form
  stamp?: string; // a result is dropped when this changes
  children?: React.ReactNode; // more buttons
} & React.InputHTMLAttributes<HTMLInputElement>;

const FILES: CheckUse[] = ["folder", "gitea", "perforce", "svn", "save", "program", "p4d", "svnadmin", "file"];

// A field with a button that tests what is typed now, saved or not. Folders and files can be opened too.
export default function CheckField({ text, example, use, job, type, stamp, children, onChange, ...input }: Props) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState<{ text: string; tone?: string; stamp?: string } | null>(null);
  const [passed, setPassed] = useState<boolean | null>(null); // the last test of what is typed now
  const [busy, setBusy] = useState(false);
  const now = said?.stamp === stamp ? said : null;
  const result = now ? passed : null;

  async function ask(open: boolean) {
    const typed = box.current!.value;
    const others: Record<string, unknown> = use === "client" || use === "remote" ? Object.fromEntries(new FormData(box.current!.form!)) : {};
    const show = (text: string, good: boolean) => {
      if (box.current?.value !== typed) return;
      setSaid({ text, tone: good ? styles.ok : styles.failed, stamp });
      if (!open) setPassed(good);
    };
    setBusy(true);
    if (!open || !now) setPassed(null);
    setSaid({ text: "확인 중", stamp });
    const { good, text: answer } = await check({ value: typed, use, open, job, clientId: others.clientId, clientSecret: others.clientSecret, ...(use === "remote" && { form: { ...others, type } }) });
    show(answer, good);
    setBusy(false);
  }

  return (
    <div className={styles.field}>
      <div className={styles.head}>
        <label htmlFor={id}><Caption text={text} example={example} /></label>
        {children}
        {FILES.includes(use) && <button type="button" disabled={busy} aria-label={`${text} 폴더 열기`} onClick={() => ask(true)}>폴더 열기</button>}
        <button type="button" data-test disabled={busy} aria-label={`${text} 테스트`} className={result === false ? styles.bad : undefined} onClick={() => ask(false)}>{result && "✓ "}테스트</button>
        <p className={now?.tone} role="status">{now?.text}</p>
      </div>
      <input id={id} ref={box} {...input} onChange={(e) => { setSaid(null); setPassed(null); onChange?.(e); }} />
    </div>
  );
}
