import { useId, useRef, useState } from "react";
import type { CheckUse, JobType } from "@/lib/types";
import Caption from "./Caption";
import { check } from "./check";
import { fill } from "./Choose";
import { Browse } from "./Finder";
import { copy, paste } from "./copy";
import { me } from "./me";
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
  const [picking, setPicking] = useState<string | null>(null);
  const wantsFile = use === "program" || use === "p4d" || use === "svnadmin" || use === "file";
  const now = said?.stamp === stamp ? said : null;
  const result = now ? passed : null;

  async function ask(open: boolean) {
    const typed = box.current!.value;
    if (open && !me.opens) {
      if (typed.trim()) setSaid((await copy(typed.trim())) ? { text: paste(), tone: styles.ok, stamp } : { text: "주소를 복사하지 못했습니다.", tone: styles.failed, stamp });
      return;
    }
    const others: Record<string, unknown> = use === "client" || use === "remote" || use === "s3" ? Object.fromEntries(new FormData(box.current!.form!)) : {};
    const show = (text: string, good: boolean) => {
      if (box.current?.value !== typed) return;
      setSaid({ text, tone: good ? styles.ok : styles.failed, stamp });
      if (!open) setPassed(good);
    };
    setBusy(true);
    if (!open || !now) setPassed(null);
    setSaid({ text: "확인 중", stamp });
    const { good, text: answer } = await check({ value: typed, use, open, job, clientId: others.clientId, clientSecret: others.clientSecret, ...((use === "remote" || use === "s3") && { form: { ...others, type } }) });
    show(answer, good);
    setBusy(false);
  }

  return (
    <div className={styles.field}>
      <div className={styles.head}>
        <label htmlFor={id}><Caption text={text} example={example} /></label>
        {children}
        {FILES.includes(use) && <button type="button" aria-label={`${text} 고르기`} aria-haspopup="dialog" onClick={() => setPicking(box.current!.value.trim())}>고르기</button>}
        {FILES.includes(use) && <button type="button" disabled={busy} aria-label={me.opens ? `${text} 폴더 열기` : `${text} 주소 복사`} onClick={() => ask(true)}>{me.opens ? "폴더 열기" : "주소 복사"}</button>}
        <button type="button" data-test disabled={busy} aria-label={`${text} 테스트`} className={result === false ? styles.bad : undefined} onClick={() => ask(false)}>{result && "✓ "}테스트</button>
        <p className={now?.tone} role="status">{now?.text}</p>
      </div>
      {picking !== null && <Browse title={text} start={wantsFile ? picking.replace(/[\\/][^\\/]*$/, "") : picking} files={wantsFile} onClose={() => setPicking(null)} onPick={(path) => { fill(box.current!, path); setPicking(null); void ask(false); }} />}
      <input id={id} ref={box} {...input} onChange={(e) => { setSaid(null); setPassed(null); onChange?.(e); }} />
    </div>
  );
}
