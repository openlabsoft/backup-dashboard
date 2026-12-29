import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { HELD } from "@/lib/held";
import type { Found, JobType } from "@/lib/types";
import form from "./Backups.module.css";
import styles from "./Choose.module.css";
import { fill } from "./Choose";
import { Sign } from "./Icon";
import Popup from "./Popup";
import { ask } from "./ask";
import { pcThere } from "./me";
import Tree, { type Here } from "./Tree";

// What it looks for: the fields right below it.
const ABOUT: Partial<Record<JobType, string>> = {
  perforce: "이 PC에서 퍼포스의 주소, 서비스 이름, 실행 파일, 데이터 폴더를 찾아 자동 입력",
  gitea: "이 PC에서 Gitea의 실행 파일, 폴더, 설정 파일, 서비스 이름을 찾아 자동 입력",
  ...(Object.fromEntries(Object.entries(HELD).map(([type, name]) => [type, type === "docker" ? "이 PC의 도커에서 컨테이너를 찾아 자동 입력" : `이 PC와 이 PC의 도커에서 ${name} 서버를 찾아 자동 입력`])) as Partial<Record<JobType, string>>),
  svn: "이 PC에서 SVN의 실행 파일과 저장소 폴더를 찾아 자동 입력",
};

type Other = { input: HTMLInputElement; value: string; label: string };
const plain = (path: string) => path.replace(/[\\/]+$/, "").replaceAll("/", "\\").toLowerCase();

// Finds the server on this PC and fills in what is still empty. By itself when the settings were never saved.
export function Finder({ type, now, onFilled, children }: { type: JobType; now: boolean; onFilled: () => void; children?: React.ReactNode }) {
  const [said, setSaid] = useState<{ text: string; good?: boolean } | null>(null);
  const [several, setSeveral] = useState<Found[] | null>(null);
  const [others, setOthers] = useState<Other[]>([]); // found, but something else is typed there
  const box = useRef<HTMLDivElement>(null);
  const begun = useRef(false);
  const take = useCallback((found: Found) => {
    const inside = box.current!.closest<HTMLElement>("[data-page]")!;
    // Where it is comes first: the fields depend on it.
    const via = inside.querySelector<HTMLSelectElement>('select[name="via"]'), typed = ["container", "host", "source", "tools"].some((name) => inside.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value.trim());
    if (found.values.via && via && via.value !== found.values.via && !typed) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(via, found.values.via);
      via.dispatchEvent(new Event("change", { bubbles: true }));
    }
    let filled = 0;
    const differ: Other[] = [];
    for (const [name, value] of Object.entries(found.values)) {
      if (name === "via") continue;
      const input = inside.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      if (!value || !input) continue;
      const typed = input.value.trim();
      if (typed) {
        if (input.offsetParent && !input.closest("[inert]") && plain(typed) !== plain(value)) differ.push({ input, value, label: input.labels?.[0]?.innerText.split("\n")[0] ?? "" });
        continue; // what somebody typed is only replaced when they say so
      }
      fill(input, value);
      if (input.offsetParent) filled++;
    }
    setSeveral(null);
    setOthers(differ);
    setSaid({ text: differ.length ? `찾은 것과 다른 칸 ${differ.length}개. 적용하면 찾은 것으로 바뀜` : filled ? `${filled}칸 자동 입력 완료` : "찾음. 이미 같은 값", good: true });
    if (filled) onFilled();
  }, [onFilled]);
  function replace() {
    for (const o of others) fill(o.input, o.value);
    setSaid({ text: `${others.length}칸 변경 완료. 저장하면 적용`, good: true });
    setOthers([]);
    onFilled();
  }
  const look = useCallback(async (quiet: boolean) => {
    setOthers([]);
    if (!quiet) setSaid({ text: "찾는 중" });
    try {
      const { found } = await ask<{ found: Found[] }>("/api/check/find", "POST", { type });
      if (found.length === 1) take(found[0]);
      else if (found.length) { setSaid(null); setSeveral(found); } else if (!quiet) setSaid({ text: "이 PC에서 찾지 못함. 직접 입력 필요", good: false });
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
      <p className={said?.good ? form.ok : said?.good === false ? form.failed : form.soft} role="status">{said?.text ?? ABOUT[type]}</p>
      {children}
      {!!others.length && (
        <div className={styles.others}>
          <ul>{others.map((o) => <li key={o.input.name}><b>{o.label}</b><span data-keep>{o.value}</span></li>)}</ul>
          <button type="button" className={form.primary} onClick={replace}>적용</button>
        </div>
      )}
      {several && <Popup title="백업할 대상 선택" sign="search" onClose={() => setSeveral(null)}><div className={styles.list}>{several.map((one) => <button key={one.title} type="button" onClick={() => take(one)}>{one.title}{one.values.source && one.values.source !== one.title && <small>{one.values.source}</small>}</button>)}</div></Popup>}
    </div>
  );
}

const VIEW = "backup-folder-view"; // the way the folders were shown last in this browser

// The folders above a path, each with its own path: D:\Git\Web is D:, Git and Web.
function steps(at: string) {
  const root = /^(?:\\\\[^\\]+\\[^\\]+|[A-Za-z]:|)[\\/]?/.exec(at)![0];
  const mark = at.includes("\\") ? "\\" : "/";
  const all = root ? [{ name: root.length > 1 ? root.replace(/[\\/]$/, "") : root, path: root }] : [];
  let path = root.replace(/[\\/]$/, "");
  for (const name of at.slice(root.length).split(/[\\/]/).filter(Boolean)) all.push({ name, path: path += mark + name });
  return all;
}

// Like the address bar of a file manager: a press on a folder goes there, a press beside them makes it a field to type in.
function Address({ at, onGo }: { at: string; onGo: (at: string) => Promise<boolean> }) {
  const [typed, setTyped] = useState<string | null>(null);
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => { if (line.current) line.current.scrollLeft = line.current.scrollWidth; }, [at, typed]); // the end matters most
  if (typed !== null) return (
    <input className={styles.address} autoFocus aria-label="주소" value={typed} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setTyped(e.target.value)} onBlur={() => setTyped(null)} onKeyDown={(e) => {
      if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
      e.preventDefault();
      e.stopPropagation(); // Esc leaves the field, not the window
      if (e.key === "Escape") setTyped(null); else void onGo(typed.trim()).then((ok) => { if (ok) setTyped(null); });
    }} />
  );
  return (
    <div ref={line} className={styles.address} data-keep title="빈 곳을 누르면 주소 직접 입력" onClick={(e) => { if (e.target === e.currentTarget) setTyped(at); }}>
      <button type="button" onClick={() => onGo("")}><span data-keep>{pcThere()}</span></button>
      {steps(at).map((s) => <Fragment key={s.path}><i aria-hidden="true">›</i><button type="button" onClick={() => onGo(s.path)}>{s.name}</button></Fragment>)}
    </div>
  );
}

// Goes through the folders of the PC with the dashboard, for a field that wants one of them. make: a new one can be made on the way.
export function Browse({ title, start, files, make, onPick, onClose }: { title: string; start: string; files: boolean; make?: boolean; onPick: (path: string) => void; onClose: () => void }) {
  const [here, setHere] = useState<Here | null>(null);
  const [said, setSaid] = useState("");
  const [word, setWord] = useState("");
  const [fresh, setFresh] = useState<string | null>(null); // the name of the folder to be made
  const [making, setMaking] = useState(false);
  const [tree, setTree] = useState(() => { try { return localStorage.getItem(VIEW) === "tree"; } catch { return false; } });
  const [round, setRound] = useState(0); // of the tree: read again once a folder was made
  const view = (as: boolean) => { setTree(as); try { localStorage.setItem(VIEW, as ? "tree" : "list"); } catch { /* only for now then */ } };
  const go = useCallback(async (at: string) => {
    try {
      setHere(await ask<Here>("/api/check/browse", "POST", { at, files }));
      setSaid("");
      setWord("");
      setFresh(null);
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
  async function create() {
    if (making) return;
    setMaking(true);
    try {
      await go((await ask<{ at: string }>("/api/check/new-folder", "POST", { at: here!.at, name: fresh })).at); // and into it, so that it only has to be chosen
      setRound((n) => n + 1);
    } catch (e) {
      setSaid((e as Error).message);
    }
    setMaking(false);
  }
  const name = steps(here?.at ?? "").at(-1)?.name ?? pcThere();
  const shown = here?.items.filter((i) => i.name.normalize("NFC").toLowerCase().includes(word.trim().normalize("NFC").toLowerCase())) ?? [];
  return (
    <Popup title={title} sign="folder" onClose={onClose}><div className={form.stack}>
      <div className={styles.bar}>
        <button type="button" aria-label="위로" title="위로" disabled={!here || here.up === null} onClick={() => go(here!.up!)}><Sign of="up" /></button>
        <Address at={here?.at ?? ""} onGo={go} />
        <label className={styles.search}><input type="search" value={word} onChange={(e) => setWord(e.target.value)} placeholder={`${name} 검색`} aria-label={`${name} 검색`} /><Sign of="search" /></label>
      </div>
      {said && <p className={form.failed} role="alert">{said}</p>}
      {fresh !== null && (
        <div className={styles.fresh}>
          <Sign of="folder" />
          <input autoFocus aria-label="새 폴더 이름" value={fresh} maxLength={120} spellCheck={false} autoComplete="off" onFocus={(e) => e.target.select()} onChange={(e) => setFresh(e.target.value)} onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
            e.preventDefault(); // neither saves the settings nor closes the window
            e.stopPropagation();
            if (e.key === "Enter") return void create();
            setFresh(null);
            setSaid("");
          }} />
          <button type="button" className={form.primary} disabled={making || !fresh.trim()} onClick={create}>만들기</button>
          <button type="button" onClick={() => { setFresh(null); setSaid(""); }}>취소</button>
        </div>
      )}
      <div className={form.tabs} role="group" aria-label="보기">
        <button type="button" aria-pressed={!tree} onClick={() => view(false)}>목록뷰</button>
        <button type="button" aria-pressed={tree} onClick={() => view(true)}>트리뷰</button>
      </div>
      {/* What is searched for comes as a list. */}
      {tree && !word.trim() ? here && <Tree at={here.at} above={steps(here.at).map((s) => s.path)} files={files} round={round} onGo={(at) => void go(at)} onPick={onPick} onSaid={setSaid} /> : <div className={`${styles.list} ${styles.folders}`} data-keep>
        {shown.map((i) => <button key={i.path} type="button" onClick={() => (i.folder ? void go(i.path) : onPick(i.path))}><Sign of={i.folder ? "folder" : "log"} />{i.name}</button>)}
        {here && !shown.length && <p className={form.soft}>{word ? "그런 이름이 없음" : files ? "비어 있음" : "하위 폴더 없음"}</p>}
      </div>}
      {!files && <p className={styles.picked} title={here?.at || undefined}><b>경로</b><span data-keep>{here?.at || "\u00a0"}</span></p>}
      {!files && <div className={form.actions}>{make && <button type="button" disabled={!here?.at || fresh !== null} title={here && !here.at ? "만들 위치 선택 필요" : undefined} onClick={() => { setSaid(""); setFresh("새 폴더"); }}>+ 새 폴더 만들기</button>}<button type="button" className={`${form.primary} ${styles.last}`} disabled={!here?.at || fresh !== null} onClick={() => onPick(here!.at)}>폴더 선택</button></div>}
    </div></Popup>
  );
}
