import { memo, useLayoutEffect, useRef } from "react";
import { written } from "@/lib/explore-path";
import type { ExploreEntry } from "@/lib/explore-types";
import FileEgg from "../FileEgg";
import { time } from "../format";
import StoreRole from "../StoreRole";
import page from "./Explorer.module.css";
import styles from "./Icons.module.css";
import { groupOf, under, useChoosing, useReading, What } from "./List";
import { idOf, type Pane } from "./pane";
import Picture from "./Picture";
import { cloudOf } from "./clouds";
import { onlyLooks, openEntry, useExplorer, type View } from "./state";
import { driveOf, sizeWord } from "./words";

type Cloud = Parameters<typeof driveOf>[0];
const SMALL: View[] = ["small", "brief"]; // with the same little pictures as the list

// The views of the files as pictures, side by side: four sizes, names alone in columns, tiles, and one below the other with what is in them.
export default function Icons({ pane, view }: { pane: Pane; view: View }) {
  const x = useExplorer(), { group, acts, menus } = x, { page: its, picked, search } = pane, entries = its?.entries ?? [], next = its?.next;
  const choose = useChoosing(pane), box = useRef<HTMLDivElement>(null), end = useReading(pane, box), columns = view === "brief";
  const parts: { title: string; its: ExploreEntry[] }[] = [];
  for (const one of entries) {
    const title = groupOf(one, group);
    if (parts.at(-1)?.title === title) parts.at(-1)!.its.push(one); else parts.push({ title, its: [one] });
  }
  // How many names fit below each other. Counted here: a grid that fills itself does not know how wide it gets.
  const grouped = group !== "none";
  useLayoutEffect(() => {
    const at = box.current;
    if (!columns || !at) return;
    const fit = () => at.style.setProperty("--rows", String(Math.max(1, Math.floor((at.clientHeight - 20 - (grouped ? 36 : 0)) / 28))));
    const watch = new ResizeObserver(fit);
    fit();
    watch.observe(at);
    return () => watch.disconnect();
  }, [columns, grouped]);
  // One listener for all of them, so that only what changes is drawn anew in a folder with thousands.
  const at = (target: EventTarget) => {
    const line = (target as Element).closest<HTMLElement>("[data-path]"), path = line && (JSON.parse(line.dataset.path!) as string[])[1];
    return { line, one: path === null ? undefined : entries.find((its) => its.path === path) };
  };
  const ticks = (target: EventTarget) => target instanceof HTMLInputElement;

  function keys(e: React.KeyboardEvent) {
    const { line, one } = at(e.target);
    if (!line || !one || e.altKey) return;
    if (e.key === "Enter") return openEntry(x, pane.pc, one);
    if (e.key === " ") { e.preventDefault(); return choose(e, one.path, true); }
    const rtl = document.documentElement.dir === "rtl", way = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[e.key];
    if (!way) return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll<HTMLElement>("[data-path]")], now = all.indexOf(line), [across, down] = way, along = columns ? down : rtl ? -across : across;
    const to = along ? all[now + along] : beyond(all, line, across, down);
    if (!to) return;
    to.focus();
    to.scrollIntoView({ block: "nearest", inline: "nearest" });
    const its = at(to).one;
    if (its) choose(e, its.path);
  }
  return (
    <div ref={box} className={styles.icons} data-view={view} role="listbox" aria-label="파일 목록" aria-multiselectable="true" aria-busy={pane.busy} data-busy={pane.busy || undefined} onKeyDown={keys}
      onClick={(e) => { const { one } = at(e.target); if (one) choose(e, one.path, ticks(e.target) || undefined); else pane.choose([]); }}
      onDoubleClick={(e) => { const { one } = at(e.target); if (one && !ticks(e.target)) openEntry(x, pane.pc, one); }}
      onContextMenu={(e) => { const { one } = at(e.target); if (one && !picked.has(one.path)) pane.choose([one.path]); menus.open(e, one); }}
      onWheel={(e) => { if (columns && !e.deltaX && !e.ctrlKey && !e.shiftKey) e.currentTarget.scrollBy({ left: (document.documentElement.dir === "rtl" ? -1 : 1) * e.deltaY }); }}>
      {parts.map(({ title, its: some }) => (
        <section key={some[0].path} role="group" aria-label={title || undefined}>
          {title && <h3>{title}</h3>}
          <div className={styles.room}>
            {some.map((one) => {
              const mark = acts.mark(pane.pc, one.path, one.folder);
              return <One key={one.path} one={one} look={onlyLooks(one, x.edit)} view={view} on={picked.has(one.path)} id={idOf(pane.pc, one.path)} cut={mark["data-cut"]} cloud={cloudOf(its)} below={search.word && search.deep ? under(its?.path ?? "", one) : ""} />;
            })}
          </div>
        </section>
      ))}
      {its && !entries.length && !pane.busy && <p className={page.empty}>{search.word ? "찾은 것 없음" : "비어 있음"}</p>}
      {pane.problem && <p className={page.empty} role="alert">{pane.problem}</p>}
      {!its && !pane.problem && <p className={page.empty}>여는 중</p>}
      {next && <div ref={end} className={styles.wait}>여는 중</div>}
    </div>
  );
}

// The nearest one in the row or column that comes next.
function beyond(all: HTMLElement[], from: HTMLElement, across: number, down: number) {
  const here = from.getBoundingClientRect();
  let best: HTMLElement | undefined, least = Infinity;
  for (const one of all) {
    const r = one.getBoundingClientRect(), far = down ? (r.top - here.top) * down : (r.left - here.left) * across, beside = Math.abs(down ? r.left - here.left : r.top - here.top);
    if (far < 2 || far * 1e4 + beside >= least) continue;
    least = far * 1e4 + beside;
    best = one;
  }
  return best;
}

const One = memo(function One({ one, look, view, on, id, cut, cloud, below }: { one: ExploreEntry; look: boolean; view: View; on: boolean; id: string; cut?: string; cloud?: Cloud; below: string }) {
  const { file, store } = one, role = store && <StoreRole copy={store.role === "permanent"} shared={store.shared} />, where = below && <small data-keep title={written(one.path)}>{below}</small>, rich = view === "tiles" || view === "content";
  return (
    <div role="option" tabIndex={0} className={styles.one} aria-selected={on} title={one.name} data-look={look || undefined} data-more={!!(role || where) || undefined} data-path={id} data-into={one.folder ? "" : undefined} data-cut={cut}>
      <input type="checkbox" tabIndex={-1} aria-hidden="true" checked={on} readOnly />
      <i>{file && !SMALL.includes(view) ? (
        <svg viewBox="-22 -21.5 44 48.4" aria-hidden="true"><FileEgg at={file.at} shapes={[file.shape]} places={[{ id: "here", drive: cloud && driveOf(cloud) }]} drill={file.drill} nth={file.nth ?? 0} fresh={false} size={one.bytes} stored={file.copy} look={file} small /></svg>
      ) : <Picture of={one} />}</i>
      {rich ? <>
        <span className={styles.says}><span><b data-keep>{one.name}</b>{role}</span>{where}<span className={page.what}><What of={one} /></span>{view === "tiles" && <em>{sizeWord(one.bytes)}</em>}</span>
        {view === "content" && <span className={styles.facts}><span>{one.at ? time(one.at) : ""}</span><em>{sizeWord(one.bytes)}</em></span>}
      </> : <><b data-keep>{one.name}</b>{role}{where}</>}
    </div>
  );
});
