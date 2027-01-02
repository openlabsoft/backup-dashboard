import { useEffect, useRef, useState } from "react";
import { tr } from "@/i18n";
import type { NotifyView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { explain, notSaved } from "./explain";
import { Sign } from "./Icon";
import look from "./Phones.module.css";

const put = (what: object) => ask("/api/notify/phone", "PUT", what);

// Saved as soon as it is changed, one after the other: changed again meanwhile, the last one is what stays. One that is not taken goes back to what it was.
export function useKept<T>(there: T, save: (value: T) => Promise<unknown>) {
  const [mine, setMine] = useState<{ value: T }>(), [state, setState] = useState<"busy" | "saved">();
  const last = useRef(there), busy = useRef(false);
  useEffect(() => {
    if (state !== "saved") return;
    const timer = setTimeout(() => { setState(undefined); setMine(undefined); }, 1800); // what is there has come by then
    return () => clearTimeout(timer);
  }, [state]);
  async function set(value: T, at: HTMLElement) {
    setMine({ value });
    last.current = value;
    if (busy.current) return;
    busy.current = true;
    setState("busy");
    try {
      let sent: T;
      do { sent = last.current; await save(sent); } while (sent !== last.current);
      setState("saved");
    } catch (e) {
      setMine(undefined);
      setState(undefined);
      notSaved(at, (e as Error).message);
    } finally { busy.current = false; }
  }
  return { value: mine ? mine.value : there, set, said: <small role="status">{state === "saved" ? "저장됨" : ""}</small> };
}

function Switch({ text, name, on }: { text: string; name: "on" | "show" | "run" | "files" | "add" | "drill" | "stores" | "plan" | "unlink"; on: boolean }) {
  const { value, set, said } = useKept(on, (next) => put({ [name]: next }));
  return <label className={styles.toggle}>{text}{said}<input type="checkbox" role="switch" name={name} checked={value} onChange={(e) => void set(e.target.checked, e.currentTarget)} /></label>;
}

const LATE = "폰에서 누른 명령이 이 시간보다 늦게 도착하면 실행하지 않아요";
// Saved once it is left, or with the enter key.
function Minutes({ minutes }: { minutes: number }) {
  const { value, set, said } = useKept(minutes, (next) => put({ minutes: next })), [typed, setTyped] = useState<string>();
  const done = (at: HTMLInputElement) => {
    if (typed === undefined) return;
    setTyped(undefined);
    if (!at.validity.valid) notSaved(at, "신호 유효 시간은 1분 이상");
    else if (Number(typed) !== value) void set(Number(typed), at);
  };
  return <div><button type="button" onPointerEnter={({ currentTarget }) => { currentTarget.title = tr(LATE); /* a title given to an element is only read out */ }} onClick={(e) => explain(e.currentTarget, LATE, 4000, 300)}>신호 유효 시간<Sign of="help" /></button>{said}<label><input type="number" name="minutes" aria-label="신호 유효 시간" min={1} required value={typed ?? value} onChange={(e) => setTyped(e.target.value)} onBlur={(e) => done(e.currentTarget)} onKeyDown={(e) => { if (e.key === "Enter") done(e.currentTarget); }} />분</label></div>;
}

// What the app may do. There is no button to save it.
export default function PhoneCan({ view: { on, show = true, run = true, files = true, add = false, drill = false, stores = false, plan = false, unlink = false, minutes = 10 } }: { view: NotifyView["phone"] }) {
  return (
    <div className={look.can}>
      <Switch text="알림 받기" name="on" on={on} />
      <Switch text="상태 보기" name="show" on={show} />
      <Switch text="지금 백업" name="run" on={run} />
      <Switch text="파일 관리" name="files" on={files} />
      <Switch text="백업 추가" name="add" on={add} />
      <Switch text="백업 일정 변경" name="plan" on={plan} />
      <Switch text="복원 테스트" name="drill" on={drill} />
      <Switch text="공용 저장소 변경" name="stores" on={stores} />
      <Switch text="PC 연결 끊기" name="unlink" on={unlink} />
      <Minutes minutes={minutes} />
    </div>
  );
}
