import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { inZip } from "@/lib/explore-path";
import type { ExploreEntry, ExploreFound, ExplorePage } from "@/lib/explore-types";
import type { Shape } from "@/lib/file-kind";
import { ask } from "./ask";
import { listLink, listNo, useInside } from "./EggInside";
import { fileLink, type Sought } from "./explorer/link";
import { Folder, Glyph, Other } from "./explorer/signs";
import { bytes, timestamp } from "./format";
import { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./FilesInside.module.css";

// The files in one backup, zip or folder, as a tree in a popup. A folder is asked for when it is opened, and its next lines when they come near.
// Only the lines in sight are drawn, each as high as the others: there can be hundreds of thousands.
const ROW = 34, SPARE = 10, SOON = 40; // as in the style; drawn beyond what is seen; read beyond it
const MOST = 2000; // the program finds no more than these
type Part = { entries: ExploreEntry[]; next?: string; total: number; no?: string };
type Want = { id: string; path: string; word: string; after?: string };
type Line = { key: string; deep: number; up?: string } & ({ one: ExploreEntry; open: boolean } | { want: Want } | { says: string; bad?: boolean });

// In which of the folders something lies that was found. In some clouds the path does not tell.
const under = (top: string, { path, name }: ExploreEntry) => (path.startsWith(top) && path.endsWith(name) ? path.slice(top.length, -name.length).replace(/^[\\/]|[\\/]$/g, "") : "");

function linesOf(path: string, word: string, parts: Record<string, Part>, open: Set<string>) {
  const lines: Line[] = [];
  const add = (id: string, at: string, key: string, deep: number, up?: string) => {
    const part = parts[id], own = { deep, up };
    for (const one of part?.entries ?? []) {
      const its = `${key}\n${one.path}`, unfolded = one.folder && open.has(its);
      lines.push({ ...own, key: its, one, open: unfolded });
      if (unfolded) add(one.path, one.path, `${key}\n${one.path}`, deep + 1, its);
    }
    const last = `${key}\n`;
    if (part?.no) lines.push({ ...own, key: last, says: part.no, bad: true });
    else if (!part || part.next) lines.push({ ...own, key: last, want: { id, path: at, word: id === at ? "" : word, after: part?.next } });
    else if (!part.entries.length && deep) lines.push({ ...own, key: last, says: "비어 있음" });
  };
  const id = word ? `?${word}` : path;
  add(id, path, id, 0);
  return { lines, top: parts[id] };
}

const Found = ({ name, word }: { name: string; word: string }) => {
  const at = word ? name.toLowerCase().indexOf(word.toLowerCase()) : -1;
  return at < 0 ? name : <>{name.slice(0, at)}<mark>{name.slice(at, at + word.length)}</mark>{name.slice(at + word.length)}</>;
};

function Tree({ path, pc, word, onTop, onWrong }: { path: string; pc: string; word: string; onTop: (page: ExplorePage) => void; onWrong: (why: string) => void }) {
  const box = useRef<HTMLDivElement>(null), asked = useRef(new Set<string>()), name = useId();
  const [parts, setParts] = useState<Record<string, Part>>({}), [open, setOpen] = useState(new Set<string>());
  const [seen, setSeen] = useState({ top: 0, high: 0 }), [active, setActive] = useState("");
  const { lines, top } = useMemo(() => linesOf(path, word, parts, open), [path, word, parts, open]);
  const from = Math.max(0, Math.min(Math.floor(seen.top / ROW), lines.length) - SPARE), to = Math.ceil((seen.top + seen.high) / ROW) + SPARE, shown = lines.slice(from, to), now = shown.findIndex(({ key }) => key === active);

  useEffect(() => {
    const node = box.current!, look = () => setSeen({ top: node.scrollTop, high: node.clientHeight }), observer = new ResizeObserver(look);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { box.current!.scrollTop = 0; }, [word]);
  // What comes near is asked for, once.
  useEffect(() => {
    for (const line of lines.slice(from, to + SOON)) {
      if (!("want" in line)) continue;
      const { id, path: at, word: sought, after } = line.want, mark = `${id}\n${after ?? ""}`;
      if (asked.current.has(mark)) continue;
      asked.current.add(mark);
      ask<ExplorePage>("/api/explore/list", "POST", { path: at, sort: "name", ...(after && { after }), ...(sought && { word: sought, deep: true }) }, pc).then((page) => {
        if (id === path) onTop(page);
        setParts((was) => ({ ...was, [id]: { entries: [...was[id]?.entries ?? [], ...page.entries], next: page.next, total: page.total } }));
      }, (e: Error) => {
        if (id === path && !after) return onWrong(e.message); // nothing of it can be seen
        asked.current.delete(mark);
        setParts((was) => ({ ...was, [id]: { ...(was[id] ?? { entries: [], total: 0 }), no: e.message } }));
      });
    }
  }, [lines, from, to, pc, path, onTop, onWrong]);

  const turn = (line: Line, want?: boolean) => {
    if (!("one" in line) || !line.one.folder || want === line.open) return;
    const { path: at } = line.one, { key } = line;
    setOpen((was) => { const now = new Set(was); if (!now.delete(key)) now.add(key); return now; });
    if (!line.open && parts[at]?.no) setParts((was) => { const { [at]: bad, ...rest } = was; return bad.entries.length ? { ...rest, [at]: { ...bad, no: undefined } } : rest; }); // once more
  };
  const go = (to: number) => {
    const node = box.current!, line = lines[Math.max(0, Math.min(to, lines.length - 1))], at = lines.indexOf(line) * ROW;
    if (!line) return;
    setActive(line.key);
    if (at < node.scrollTop) node.scrollTop = at;
    else if (at + ROW > node.scrollTop + node.clientHeight) node.scrollTop = at + ROW - node.clientHeight;
  };
  function keys(e: React.KeyboardEvent) {
    const at = lines.findIndex(({ key }) => key === active), now = lines[at], page = Math.max(1, Math.floor(seen.high / ROW) - 1), by = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }[e.key];
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (by) go(at < 0 ? 0 : at + by);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(lines.length - 1);
    else if (!now) return;
    else if (e.key === "Enter" || e.key === " ") turn(now);
    else if (e.key === "ArrowRight") { if ("one" in now && now.open) go(at + 1); else turn(now, true); }
    else if (e.key === "ArrowLeft") { if ("one" in now && now.open) turn(now, false); else if (now.up) go(lines.findIndex(({ key }) => key === now.up)); }
    else return;
    e.preventDefault();
  }
  const waits = !top, none = top && !top.entries.length && !top.next;
  return <>
    <div className={styles.list} data-word={word ? "" : undefined}>
      <div className={styles.titles} aria-hidden="true"><span>이름</span><span>바뀐 날짜</span><span>용량</span></div>
      <div ref={box} className={styles.tree} role="tree" tabIndex={0} aria-label="파일 목록" aria-busy={waits} aria-activedescendant={now < 0 ? undefined : `${name}${from + now}`}
        onScroll={(e) => setSeen({ top: e.currentTarget.scrollTop, high: e.currentTarget.clientHeight })} onKeyDown={keys}>
        {waits || none ? <p className={styles.middle} role={top?.no ? "alert" : undefined} data-bad={!!top?.no || undefined}>{top?.no ?? (waits ? "여는 중" : word ? "찾은 것 없음" : "비어 있음")}</p> : <div role="presentation" style={{ height: lines.length * ROW }}>
          <div role="presentation" style={{ transform: `translateY(${from * ROW}px)` }}>
            {shown.map((line, i) => {
              const { key, deep } = line, way = word && !deep && "one" in line ? under(path, line.one) : "", its = { className: styles.line, style: { "--deep": deep } as React.CSSProperties };
              if (!("one" in line)) return <div key={key} id={`${name}${from + i}`} {...its} role="treeitem" aria-level={deep + 1} aria-selected={key === active} data-says data-bad={("says" in line && line.bad) || undefined}><i /><span>{"says" in line ? line.says : "여는 중"}</span></div>;
              const { one } = line;
              return (
                <div key={key} id={`${name}${from + i}`} {...its} role="treeitem" aria-level={deep + 1} aria-selected={key === active} aria-expanded={one.folder ? line.open : undefined} data-folder={one.folder || undefined} onClick={() => { setActive(key); turn(line); }}>
                  <i data-open={line.open || undefined}>{one.folder && <Glyph of="right" size={13} />}</i>
                  <span className={styles.name}>{one.folder ? <Folder size={19} /> : <Other size={18} />}<b data-keep title={one.name}><Found name={one.name} word={deep ? "" : word} /></b>{way && <small data-keep title={way}>{way}</small>}{one.files !== undefined && <small>{one.files.toLocaleString()}개</small>}</span>
                  <time>{one.at ? timestamp(one.at) : ""}</time>
                  <span className={styles.size}>{one.bytes === null ? "" : bytes(one.bytes)}</span>
                </div>
              );
            })}
          </div>
        </div>}
      </div>
    </div>
    <span className={styles.found} role="status">{word && top && !top.no ? (top.total >= MOST ? `${MOST.toLocaleString()}개까지만 표시` : `${top.total.toLocaleString()}개 찾음`) : ""}</span>
  </>;
}

const Count = ({ to }: { to: Sought }) => {
  const its = useInside(to);
  return <div><dt>파일 개수</dt><dd data-waits={!its || its === "wrong" || undefined}>{!its ? "확인 중" : its === "wrong" ? "확인 불가" : `${its.files.toLocaleString()}개`}</dd></div>;
};

// shape: what the egg shows it as. What cannot be opened says why in the place of the list.
export default function FilesInside({ to, shape, onClose }: { to: Sought; shape?: Shape; onClose: () => void }) {
  const { pc, job, place, name } = to, closed = listNo(to, shape);
  const [at, setAt] = useState<{ path: string; entry: ExploreEntry }>(), [wrong, setWrong] = useState(""), [top, setTop] = useState<ExplorePage>();
  const [typed, setTyped] = useState(""), [word, setWord] = useState(""), body = useRef<HTMLDivElement>(null), no = closed || wrong;
  useEffect(() => {
    if (closed) return;
    let left = false;
    ask<ExploreFound>("/api/explore/find", "POST", { job, place, name }, pc).then(({ entry }) => {
      if (left) return;
      if (!entry) setWrong("백업 파일이 저장 위치에 없음");
      else setAt({ path: entry.file?.shape === "folder" ? entry.path : inZip(entry.path), entry });
    }, (e: Error) => { if (!left) setWrong(e.message); });
    return () => { left = true; };
  }, [closed, pc, job, place, name]);
  useEffect(() => { const later = setTimeout(() => setWord(typed.trim()), 250); return () => clearTimeout(later); }, [typed]);
  const onTop = useCallback((page: ExplorePage) => setTop((was) => was ?? page), []);
  const size = at?.entry.bytes, folder = shape === "folder";
  return (
    <Popup broad tall sign="lines" title={name ? <span data-keep>{name}</span> : "파일 목록"} onClose={onClose}>
      <div ref={body} className={styles.all}>
        {!no && <div className={styles.head}>
          <dl>
            <Count to={to} />
            <div><dt>{folder ? "폴더 크기" : "파일 크기"}</dt><dd data-waits={size == null || undefined}>{!at ? "확인 중" : size == null ? "확인 불가" : bytes(size)}</dd></div>
            {!folder && <div><dt>압축 푼 용량</dt><dd data-waits={!top || undefined}>{top?.zip ? bytes(top.zip.bytes) : "확인 중"}</dd></div>}
          </dl>
          <label className={styles.find}><Sign of="search" /><input type="search" value={typed} maxLength={100} placeholder="파일 이름 검색" aria-label="파일 이름 검색" autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); body.current?.querySelector<HTMLElement>("[role=tree]")?.focus(); } }} /></label>
        </div>}
        {no ? <div className={styles.list}><p className={styles.middle} role="alert" data-bad>{no}</p></div>
          : at ? <Tree path={at.path} pc={pc} word={word} onTop={onTop} onWrong={setWrong} />
          : <div className={styles.list}><p className={styles.middle}>여는 중</p></div>}
        <footer className={styles.foot}><a href={no ? fileLink(to) : listLink(to)} target="_blank" rel="noopener" draggable={false}><Sign of="folder" />탐색기에서 열기</a></footer>
      </div>
    </Popup>
  );
}
