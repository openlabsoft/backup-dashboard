import { buttonState } from "./explain";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { CheckUse, JobType, RoomView } from "@/lib/types";
import Caption from "./Caption";
import { useOpeningCheck } from "./opening-check";
import { check } from "./check";
import { fill } from "./Choose";
import { Pc } from "./depots";
import { Browse } from "./Finder";
import { opens } from "./me";
import { inUse, unfold } from "./folds";
import styles from "./Backups.module.css";
import Steady from "./Steady";
import { boxOf, placeOf, valuesIn } from "./values";

type Props = {
  text: string;
  example?: string;
  use: CheckUse;
  job?: string; // id, for the checks that need the saved connection to Google
  type?: JobType; // for "remote", which tests the whole form
  stamp?: string; // a result is dropped when this changes
  connect?: () => Promise<string>; // there while the cloud is not connected: a test connects first. Says how that goes
  browse?: boolean; // a folder, though the test looks at more than that
  children?: React.ReactNode; // more buttons
  onRoom?: (room?: RoomView) => void;
  onTested?: (good: boolean | null) => void; // how the test of what is typed went; null: it was not tested yet
} & React.InputHTMLAttributes<HTMLInputElement>;

const FILES: CheckUse[] = ["folder", "gitea", "perforce", "svn", "save", "program", "p4d", "svnadmin", "file", "sqlite", "jenkins"];

// A field with a button that tests what is typed now, saved or not. Folders and files can be opened too.
export default function CheckField({ text, example, use, job, type, stamp, connect, browse, children, onChange, onTested, onRoom, ...input }: Props) {
  const id = useId(), pc = useContext(Pc);
  const box = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState<{ text: string; tone?: string; preview?: boolean; stamp?: string } | null>(null);
  const [passed, setPassed] = useState<boolean | null>(null); // the last test of what is typed now
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const wantsFile = use === "program" || use === "p4d" || use === "svnadmin" || use === "file" || use === "sqlite";
  const now = said?.stamp === stamp ? said : null;
  const result = now ? passed : null;

  const round = useRef(0);
  useOpeningCheck(box, (owner) => {
    const input = box.current!;
    if (input.value.trim() || input.placeholder) void ask(false, false, owner);
  });

  async function ask(open: boolean, byHand = false, owner?: string) {
    const turn = ++round.current;
    const typed = box.current!.value;
    const others: Record<string, unknown> = use === "client" || use === "remote" || use === "s3" ? valuesIn(box.current!.form!, boxOf(box.current!)) : {};
    const show = (text: string, good: boolean) => {
      if (box.current?.value !== typed) return;
      setSaid({ text, preview: !!owner, tone: good ? styles.ok : styles.failed, stamp });
      if (!open) setPassed(good);
      if (!open) onTested?.(good);
      if (!owner && !open && !good && box.current.offsetParent === null && inUse(box.current)) unfold(box.current); // what is not right is not left folded away
      if (!open && good) box.current?.closest("[data-wrong]")?.removeAttribute("data-wrong"); // right after all
    };
    setBusy(true);
    if (!open || !now) setPassed(null);
    setSaid({ text: "확인 중", preview: !!owner, stamp });
    const { good, text: answer, room } = await check({ value: typed, use, open, ...(onRoom && !open && { room: true }), ...(byHand && use === "drive" && { again: true }), job: owner ?? job, ...(owner && { preview: true }), place: placeOf(box.current!), clientId: others.clientId, clientSecret: others.clientSecret, ...((use === "remote" || use === "s3") && { form: { ...others, type } }) });
    if (turn !== round.current) return;
    if (!open && box.current?.value === typed) onRoom?.(room);
    show(answer, good);
    setBusy(false);
  }

  // Only a trusted click may start sign-in.
  const waits = useRef(false);
  async function test(byHand: boolean) {
    if (!byHand || !connect) return void ask(false, byHand);
    waits.current = true;
    setPassed(null);
    setSaid({ text: "연결 먼저 진행", stamp });
    const text = await connect();
    setSaid({ text, stamp });
  }
  const latest = useRef(ask);
  useEffect(() => { latest.current = ask; });
  const connected = !connect;
  useEffect(() => {
    if (!connected || !waits.current) return;
    waits.current = false;
    const timer = setTimeout(() => void latest.current(false, true));
    return () => clearTimeout(timer);
  }, [connected]);

  return (
    <div className={styles.field}>
      <div className={styles.head}>
        <label htmlFor={id}><Caption text={text} example={example} /></label>
        {children}
        {(browse || FILES.includes(use)) && <button type="button" aria-label={`${text} 찾아보기`} aria-haspopup="dialog" onClick={() => setPicking(box.current!.value.trim())}>찾아보기</button>}
        {opens(pc) && FILES.includes(use) && <button type="button" {...buttonState(busy && "확인 중", "busy")} aria-label={`${text} 폴더 열기`} onClick={() => ask(true)}>폴더 열기</button>}
        <button type="button" data-test {...buttonState(busy && "확인 중", "busy")} aria-label={`${text} 테스트`} className={result === false ? styles.bad : undefined} onClick={(e) => void test(e.nativeEvent.isTrusted)}><Steady of={["테스트", "✓ 테스트"]} now={result ? "✓ 테스트" : "테스트"} /></button>
        <p data-preview={now?.preview || undefined} className={now?.tone === styles.failed ? `${styles.failed} ${styles.below}` : now?.tone} title={now?.text} role="status">{now?.text}</p>
      </div>
      {picking !== null && <Browse title={text} start={wantsFile ? picking.replace(/[\\/][^\\/]*$/, "") : picking} files={wantsFile} make={use === "save"} onClose={() => setPicking(null)} onPick={(path) => { fill(box.current!, path); setPicking(null); void ask(false); }} />}
      <input id={id} ref={box} {...input} onChange={(e) => { setSaid(null); setPassed(null); onTested?.(null); onChange?.(e); }} />
    </div>
  );
}
