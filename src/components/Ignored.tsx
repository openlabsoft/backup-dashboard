import { useEffect, useId, useRef, useState } from "react";
import styles from "./Backups.module.css";
import Caption from "./Caption";
import { Sign } from "./Icon";
import { ask } from "./ask";

const OFTEN = [".git", "node_modules", "Intermediate", "DerivedDataCache", "Saved", "Binaries"];
const parts = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// The folders that are left out of a backup, added one after the other. They are sent as one text with commas.
export default function Ignored({ saved, at }: { saved: string[]; at: string }) {
  const [all, setAll] = useState(saved);
  const [typed, setTyped] = useState("");
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const with_ = (more: string[]) => more.reduce((list, one) => (list.some((o) => same(o, one)) ? list : [...list, one]), all);
  const add = () => { setAll(with_(parts(typed))); setTyped(""); box.current?.focus(); };
  // Says which of them really are in the folder of the backup.
  const [there, setThere] = useState<string[]>([]);
  const names = [...OFTEN, ...all].join(",");
  useEffect(() => {
    let old = false;
    const timer = setTimeout(async () => {
      const found = at.trim() ? await ask<{ found: string[] }>("/api/check/holds", "POST", { at, names: names.split(",") }).then((r) => r.found, () => []) : [];
      if (!old) setThere(found);
    }, 500);
    return () => { old = true; clearTimeout(timer); };
  }, [at, names]);
  const has = (one: string) => there.some((t) => same(t, one));
  const mark = (one: string) => has(one) && <em>있음</em>;
  const often = [...OFTEN].sort((a, b) => Number(has(b)) - Number(has(a)));
  return (
    <div className={styles.ignored}>
      <label htmlFor={id}><Caption text="제외할 폴더 (없으면 비워 둠)" example="백업에서 제외. 이름만 적으면 그 이름의 폴더 모두 제외" /></label>
      {/* One that is left out already stays in its place, dimmed, so that nothing moves. */}
      <p className={styles.often}><span>자주 쓰는 것</span>{often.map((o) => { const used = all.some((a) => same(a, o)); return <button key={o} type="button" className={used ? styles.dim : undefined} disabled={used} onClick={() => setAll([...all, o])}><span data-keep>+ {o}</span>{mark(o)}</button>; })}</p>
      <span className={styles.plus}>
        <input id={id} ref={box} value={typed} placeholder="예: .git" autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault(); // adds it and does not save the settings
          add();
        }} />
        <button type="button" disabled={!typed.trim()} onClick={add}>+ 추가</button>
      </span>
      {!!all.length && <ul>{all.map((one) => <li key={one}><span data-keep>{one}</span>{mark(one)}<button type="button" aria-label={`${one} 빼기`} title="빼기" onClick={() => setAll(all.filter((o) => o !== one))}><Sign of="close" /></button></li>)}</ul>}
      {/* What is typed but not added yet counts too. */}
      <input type="hidden" name="skip" value={with_(parts(typed)).join(", ")} />
    </div>
  );
}
