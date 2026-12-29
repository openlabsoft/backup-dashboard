import { useEffect, useRef, useState } from "react";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { Browse } from "./Finder";
import { Sign } from "./Icon";
import { forPc } from "./me";

const same = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

// Folders outside of the one of Gitea that belong to it, as many as there are. Those that its settings name are offered.
export default function Also({ saved, source, configFile }: { saved: string[]; source: string; configFile: string }) {
  const [all, setAll] = useState(saved);
  const [typed, setTyped] = useState("");
  const [picking, setPicking] = useState(false);
  const [found, setFound] = useState<string[]>([]);
  const box = useRef<HTMLInputElement>(null);
  const with_ = (one: string) => (!one.trim() || all.some((o) => same(o, one.trim())) ? all : [...all, one.trim()]);
  const add = (one: string) => { setAll(with_(one)); setTyped(""); };
  useEffect(() => {
    let old = false;
    const timer = setTimeout(async () => {
      const out = source.trim() && configFile.trim() ? await ask<{ found: string[] }>("/api/check/outside", "POST", { source, configFile }).then((r) => r.found, () => []) : [];
      if (!old) setFound(out);
    }, 500);
    return () => { old = true; clearTimeout(timer); };
  }, [source, configFile]);
  return (
    <div className={styles.ignored}>
      <label htmlFor="also-folder">{`추가할 폴더 (${all.length}개)`}</label>
      <p className={styles.soft}>Gitea 폴더 밖에 있는 저장소, 데이터베이스 폴더. 여러 개 가능</p>
      {/* One that is added already stays in its place, dimmed, so that nothing moves. */}
      <p className={styles.often}><span>설정 파일에서 찾은 폴더</span>{found.map((one) => { const used = all.some((a) => same(a, one)); return <button key={one} type="button" className={used ? styles.dim : undefined} disabled={used} onClick={() => add(one)}><span data-keep>+ {one}</span></button>; })}</p>
      <span className={styles.plus}>
        <input id="also-folder" ref={box} value={typed} placeholder={forPc("예: E:\\gitea-repositories", "예: /srv/gitea-repositories")} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault(); // adds it and does not save the settings
          add(typed);
        }} />
        <button type="button" onClick={() => setPicking(true)}>찾아보기</button>
        <button type="button" disabled={!typed.trim()} onClick={() => { add(typed); box.current?.focus(); }}>+ 추가</button>
      </span>
      {!!all.length && <ul>{all.map((one) => <li key={one}><span data-keep>{one}</span><button type="button" aria-label={`${one} 빼기`} title="빼기" onClick={() => setAll(all.filter((o) => o !== one))}><Sign of="close" /></button></li>)}</ul>}
      {picking && <Browse title="추가할 폴더" start={typed.trim() || source} files={false} onClose={() => setPicking(false)} onPick={(at) => { add(at); setPicking(false); }} />}
      {/* What is typed but not added yet counts too. */}
      <input type="hidden" name="also" value={with_(typed).join("\n")} />
    </div>
  );
}
