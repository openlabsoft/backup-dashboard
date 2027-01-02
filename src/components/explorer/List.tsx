import { useEffect, useRef } from "react";
import { written, zipOf } from "@/lib/explore-path";
import { isPre, PRE_NAME } from "@/lib/pre";
import type { ExploreEntry, ExploreSort } from "@/lib/explore-types";
import { date, time } from "../format";
import { Sign } from "../Icon";
import StoreRole from "../StoreRole";
import ColumnEdge, { ownCols } from "./Columns";
import styles from "./Explorer.module.css";
import { isOwn } from "./own";
import type { Pane } from "./pane";
import Picture from "./Picture";
import { onlyLooks, openEntry, useExplorer } from "./state";
import { drillWord, insideWord, sizeWord } from "./words";

const COLUMNS: [ExploreSort, string][] = [["name", "이름"], ["at", "날짜"], ["card", "내용"], ["bytes", "용량"]];

// Choosing as in any file manager: a press, with Ctrl one more or less, with Shift all from the last one to this one.
export function useChoosing(pane: Pane) {
  const from = useRef<string>(undefined);
  return (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, path: string, add = e.ctrlKey || e.metaKey) => {
    const all = pane.page?.entries.map((one) => one.path) ?? [], start = from.current === undefined ? -1 : all.indexOf(from.current), end = all.indexOf(path);
    if (e.shiftKey && start >= 0) {
      const range = all.slice(Math.min(start, end), Math.max(start, end) + 1);
      return pane.choose(add ? [...new Set([...pane.picked, ...range])] : range);
    }
    from.current = path;
    pane.choose(!add ? [path] : pane.picked.has(path) ? [...pane.picked].filter((one) => one !== path) : [...pane.picked, path]);
  };
}
// The next lines are read before the end comes into sight. What it gives belongs on the last thing in the box.
export function useReading({ page, picked, more }: Pane, box: React.RefObject<HTMLElement | null>) {
  const end = useRef<HTMLDivElement>(null), next = page?.next;
  useEffect(() => {
    if (!next || !end.current) return;
    const near = new IntersectionObserver(([one]) => { if (one.isIntersecting) more(); }, { root: box.current, rootMargin: "600px" });
    near.observe(end.current);
    return () => near.disconnect();
  }, [next, more, box]);
  // One that was asked for from the dashboard can lie far down.
  const shown = useRef("");
  useEffect(() => {
    if (!page || shown.current === page.path) return;
    const its = box.current?.querySelector(`[aria-selected="true"]`);
    if (picked.size && !its) return; // not read yet
    shown.current = page.path;
    its?.scrollIntoView({ block: "center" });
  }, [page, picked, box]);
  return end;
}
// Of what was found in the folders below: in which of them. Two files can have the same name.
export const under = (top: string, { path, name }: ExploreEntry) => (path.startsWith(top) && path.endsWith(name) ? path.slice(top.length, -name.length).replace(/^[\\/]|[\\/]$/g, "") : "");
// The heading over a line, when another group begins there.
export const groupOf = (one: ExploreEntry, by: string) => (by === "card" ? one.file?.card.name ?? (one.folder ? "폴더" : isOwn(one.path) || zipOf(one.path) ? "일반 파일" : "백업 파일 아님") : by === "day" ? (one.at ? date(Date.parse(one.at), true) : "날짜 없음") : "");

export default function List({ pane, slim }: { pane: Pane; slim?: boolean }) {
  const x = useExplorer(), { order, group, acts, menus } = x, { page, picked } = pane;
  const choose = useChoosing(pane), box = useRef<HTMLDivElement>(null), end = useReading(pane, box);
  const shown = COLUMNS.filter(([id]) => !slim || id !== "card"), ids = shown.map(([id]) => id), cols = !slim ? "full" : x.panes[1] === pane ? "right" : "left";
  const entries = page?.entries ?? [], next = page?.next;

  const all = entries.length > 0 && entries.every((one) => picked.has(one.path));
  function keys(e: React.KeyboardEvent) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const lines = [...box.current!.querySelectorAll<HTMLElement>("[role=row][data-path]")], now = lines.indexOf((e.target as Element).closest<HTMLElement>("[role=row]")!);
    if (by && now >= 0) {
      e.preventDefault();
      const to = Math.max(0, Math.min(lines.length - 1, now + by));
      lines[to].focus();
      choose(e, entries[to].path);
    } else if (e.key === "Enter" && now >= 0 && e.target === lines[now]) openEntry(x, pane.pc, entries[now]);
    else if (e.key === " " && now >= 0 && e.target === lines[now]) { e.preventDefault(); choose(e, entries[now].path, true); }
  }
  return (
    <div ref={box} className={styles.list} role="grid" aria-label="파일 목록" aria-multiselectable="true" aria-busy={pane.busy} data-busy={pane.busy || undefined} data-slim={slim || undefined} data-columns {...ownCols(x.cols, cols, ids)} onKeyDown={keys}
      onClick={(e) => { if (e.target === e.currentTarget) pane.choose([]); }} onContextMenu={(e) => { if (!(e.target as Element).closest("[data-path]")) menus.open(e); }}>
      <div role="row" className={styles.titles}>
        <span role="columnheader"><input type="checkbox" aria-label="모두 선택" checked={all} onChange={() => pane.choose(all ? [] : entries.map((one) => one.path))} /></span>
        {shown.map(([id, text]) => (
          <span key={id} role="columnheader" data-col={id} aria-sort={order.sort === id ? (order.down ? "descending" : "ascending") : undefined}>
            <button type="button" onClick={() => x.setOrder({ sort: id, down: order.sort === id && !order.down })}><span>{text}</span>{order.sort === id && <i data-down={order.down || undefined}><Sign of="up" /></i>}</button>
            <ColumnEdge of={cols} id={id} ids={ids} text={text} />
          </span>
        ))}
      </div>
      {entries.map((one, i) => {
        const title = groupOf(one, group), on = picked.has(one.path);
        return (
          <div key={one.path} role="presentation">
            {title && (!i || title !== groupOf(entries[i - 1], group)) && <h3 className={styles.group}>{title}</h3>}
            <div role="row" tabIndex={0} className={styles.line} aria-selected={on} data-view={onlyLooks(one, x.edit) || undefined} {...acts.mark(pane.pc, one.path, one.folder)}
              onClick={(e) => choose(e, one.path)} onDoubleClick={() => openEntry(x, pane.pc, one)} onContextMenu={(e) => { if (!on) pane.choose([one.path]); menus.open(e, one); }}>
              <span role="gridcell" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}><input type="checkbox" tabIndex={-1} aria-label={one.name} checked={on} onChange={() => choose({ ctrlKey: true, metaKey: false, shiftKey: false }, one.path)} /></span>
              <span role="gridcell" className={styles.name}><i><Picture of={one} /></i><b data-keep title={one.name}>{one.name}</b>{pane.search.word && pane.search.deep && <small data-keep title={written(one.path)}>{under(page?.path ?? "", one)}</small>}{one.store && <StoreRole copy={one.store.role === "permanent"} shared={one.store.shared} />}</span>
              <span role="gridcell" className={styles.when}>{one.at ? time(one.at) : ""}</span>
              {!slim && <span role="gridcell" className={styles.what}><What of={one} /></span>}
              <span role="gridcell" className={styles.size}>{sizeWord(one.bytes)}</span>
            </div>
          </div>
        );
      })}
      {page && !entries.length && !pane.busy && <p className={styles.empty}>{pane.search.word ? "찾은 것 없음" : "비어 있음"}</p>}
      {pane.problem && <p className={styles.empty} role="alert">{pane.problem}</p>}
      {!page && !pane.problem && <p className={styles.empty}>여는 중</p>}
      {next && <div ref={end} className={styles.wait}>여는 중</div>}
    </div>
  );
}

export function What({ of }: { of: ExploreEntry }) {
  const { edit } = useExplorer(), { file, folder, inside, path } = of;
  if (isOwn(path) || zipOf(path)) return null;
  if (!file) return folder ? <span data-mixed={(typeof inside === "object" && inside.others > 0 && inside.backups > 0) || undefined}>{insideWord(inside)}</span> : onlyLooks(of, edit) && <em>보기만 가능</em>;
  const drill = file.drill && drillWord[file.drill];
  return <><span data-keep>{file.card.name}</span>{drill && <em data-drill={file.drill}>{drill}</em>}{isPre(of.name) && <em>{PRE_NAME}</em>}{file.lock && <em>잠김</em>}</>;
}
