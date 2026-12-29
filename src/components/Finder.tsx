import { useCallback, useEffect, useRef, useState } from "react";
import type { Found, JobType } from "@/lib/types";
import form from "./Backups.module.css";
import styles from "./Choose.module.css";
import { fill } from "./Choose";
import { Sign } from "./Icon";
import Popup from "./Popup";
import { ask } from "./SignIn";

// Finds the server on this PC and fills in what is still empty. By itself when the settings were never saved.
export function Finder({ type, now, onFilled }: { type: JobType; now: boolean; onFilled: () => void }) {
  const [said, setSaid] = useState<{ text: string; good?: boolean } | null>(null);
  const [several, setSeveral] = useState<Found[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const begun = useRef(false);
  const take = useCallback((found: Found) => {
    const inside = box.current!.closest("form")!;
    let filled = 0;
    for (const [name, value] of Object.entries(found.values)) {
      const input = inside.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      if (!value || !input || input.value.trim()) continue; // what somebody typed stays
      fill(input, value);
      if (input.offsetParent) filled++;
    }
    setSeveral(null);
    setSaid({ text: filled ? `이 PC에서 찾아 ${filled}칸을 채웠습니다. 맞는지 확인하세요.` : "찾았지만 빈칸이 없어서 그대로 두었습니다.", good: true });
    if (filled) onFilled();
  }, [onFilled]);
  const look = useCallback(async (quiet: boolean) => {
    if (!quiet) setSaid({ text: "찾는 중" });
    try {
      const { found } = await ask<{ found: Found[] }>("/api/check/find", "POST", { type });
      if (found.length === 1) take(found[0]);
      else if (found.length) { setSaid(null); setSeveral(found); } else if (!quiet) setSaid({ text: "이 PC에서 찾지 못했습니다. 직접 넣어 주세요.", good: false });
    } catch (e) {
      if (!quiet) setSaid({ text: (e as Error).message, good: false });
    }
  }, [type, take]);
  useEffect(() => {
    if (!now || begun.current) return;
    begun.current = true;
    void look(true);
  }, [now, look]);
  return (
    <div ref={box} className={styles.finder}>
      <button type="button" onClick={() => look(false)}><Sign of="search" />자동으로 찾기</button>
      <p className={said?.good ? form.ok : said?.good === false ? form.failed : form.soft} role="status">{said?.text ?? "이 PC에 설치된 것을 찾아 빈칸을 채웁니다"}</p>
      {several && <Popup title="어느 것을 백업할까요?" sign="search" onClose={() => setSeveral(null)}><div className={styles.list}>{several.map((one) => <button key={one.title} type="button" onClick={() => take(one)}>{one.title}{one.values.source && one.values.source !== one.title && <small>{one.values.source}</small>}</button>)}</div></Popup>}
    </div>
  );
}

type Here = { at: string; up: string | null; items: { name: string; path: string; folder: boolean }[] };

// Goes through the folders of the PC with the dashboard, for a field that wants one of them.
export function Browse({ title, start, files, onPick, onClose }: { title: string; start: string; files: boolean; onPick: (path: string) => void; onClose: () => void }) {
  const [here, setHere] = useState<Here | null>(null);
  const [said, setSaid] = useState("");
  const [word, setWord] = useState("");
  const go = useCallback(async (at: string) => {
    try {
      setHere(await ask<Here>("/api/check/browse", "POST", { at, files }));
      setSaid("");
      setWord("");
    } catch (e) {
      setSaid((e as Error).message);
      return false;
    }
    return true;
  }, [files]);
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void go(start).then((ok) => { if (!ok) void go(""); }); // what is typed is not there (yet)
  }, [go, start]);
  const shown = here?.items.filter((i) => i.name.normalize("NFC").toLowerCase().includes(word.trim().normalize("NFC").toLowerCase())) ?? [];
  return (
    <Popup title={title} sign="folder" onClose={onClose}><div className={form.stack}>
      <div className={styles.at}>
        <button type="button" disabled={!here || here.up === null} onClick={() => go(here!.up!)}>위로</button>
        <b data-keep>{here?.at || "이 PC"}</b>
      </div>
      <input type="search" value={word} onChange={(e) => setWord(e.target.value)} placeholder="이름으로 찾기" aria-label="이름으로 찾기" />
      {said && <p className={form.failed} role="alert">{said}</p>}
      <div className={`${styles.list} ${styles.folders}`} data-keep>
        {shown.map((i) => <button key={i.path} type="button" onClick={() => (i.folder ? void go(i.path) : onPick(i.path))}><Sign of={i.folder ? "folder" : "log"} />{i.name}</button>)}
      </div>
      {here && !shown.length && <p className={form.soft}>{word ? "그런 이름이 없습니다." : files ? "비어 있습니다." : "안에 폴더가 없습니다."}</p>}
      {!files && <div className={form.actions}><button type="button" className={form.primary} disabled={!here?.at} onClick={() => onPick(here!.at)}>이 폴더 고르기</button></div>}
    </div></Popup>
  );
}
