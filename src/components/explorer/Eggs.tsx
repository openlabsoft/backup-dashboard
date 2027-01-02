import { useEffect, useRef, useState } from "react";
import type { ExploreEntry } from "@/lib/explore-types";
import eggs from "../Eggs.module.css";
import { Tiny } from "../Egg";
import FileEgg from "../FileEgg";
import { bytes, date, dayKey } from "../format";
import Icon from "../Icon";
import styles from "./Eggs.module.css";
import page from "./Explorer.module.css";
import { useChoosing } from "./List";
import type { Pane } from "./pane";
import Picture from "./Picture";
import { onlyLooks, openEntry, useExplorer } from "./state";
import { driveOf, sumOf } from "./words";

const FEW = 8; // on a shelf before all of them are asked for
const day = (at: string) => (dayKey(at) === dayKey(new Date().toISOString()) ? "오늘" : date(Date.parse(at), Date.now() - Date.parse(at) > 300 * 86_400_000));
const SHAPES = [["whole", "압축 파일 1개"], ["split", "나눈 압축 파일"], ["folder", "폴더"]] as const;

// The backup files as eggs, each card on a shelf of its own, also those in the folders below.
export default function Eggs({ pane }: { pane: Pane }) {
  const x = useExplorer(), { menus } = x, { more } = pane, its = pane.page, box = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null), next = its?.next;
  const choose = useChoosing(pane), [all, setAll] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!next || !end.current) return;
    const near = new IntersectionObserver(([one]) => { if (one.isIntersecting) more(); }, { root: box.current, rootMargin: "600px" });
    near.observe(end.current);
    return () => near.disconnect();
  }, [next, more]);
  const shown = useRef("");
  useEffect(() => {
    if (!its || shown.current === its.path) return;
    const one = box.current?.querySelector(`[aria-pressed="true"]`);
    if (pane.picked.size && !one) return;
    shown.current = its.path;
    one?.scrollIntoView({ block: "center" });
  }, [its, pane.picked]);
  const entries = its?.entries ?? [], shelves = Map.groupBy(entries.filter((one) => one.file), (one) => one.file!.card.id), rest = entries.filter((one) => !one.file);
  const attributes = (one: ExploreEntry) => ({
    "aria-pressed": pane.picked.has(one.path), title: one.name, ...x.acts.mark(pane.pc, one.path, one.folder),
    onClick: (e: React.MouseEvent) => choose(e, one.path), onDoubleClick: () => openEntry(x, pane.pc, one),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); openEntry(x, pane.pc, one); } },
    onContextMenu: (e: React.MouseEvent) => { if (!pane.picked.has(one.path)) pane.choose([one.path]); menus.open(e, one); },
  });
  return (
    <div ref={box} className={`${styles.shelves} ${eggs.eggs}`} role="group" aria-label="파일 목록" aria-busy={pane.busy} data-busy={pane.busy || undefined}
      onClick={(e) => { if (!(e.target as Element).closest("button")) pane.choose([]); }} onContextMenu={(e) => { if (!(e.target as Element).closest("[data-path]")) menus.open(e); }}>
      {rest.length > 0 && <div className={styles.tiles}>{rest.map((one) => <button key={one.path} type="button" className={styles.tile} data-view={onlyLooks(one, x.edit) || undefined} {...attributes(one)}><Picture of={one} size={30} /><b data-keep>{one.name}</b></button>)}</div>}
      {[...shelves].map(([id, files]) => {
        const { card } = files[0].file!, whole = all.has(id) || files.slice(FEW).some((one) => pane.picked.has(one.path)), sum = sumOf(files);
        return (
          <section key={id} className={styles.shelf}>
            <header>
              <i data-kind={card.type}><Icon type={card.type} /></i><h3 data-keep>{card.name}</h3><em>{`${files.length}개`}</em>{sum > 0 && <small>{bytes(sum)}</small>}
              {files.length > FEW && <button type="button" aria-expanded={whole} onClick={() => { if (whole) pane.choose([]); setAll((was) => { const now = new Set(was); if (whole) now.delete(id); else now.add(id); return now; }); }}>{whole ? "접기" : "모두 보기"}</button>}
            </header>
            <div className={styles.board}>
              {(whole ? files : files.slice(0, FEW)).map((one) => (
                <button key={one.path} type="button" className={styles.egg} {...attributes(one)}>
                  <svg viewBox="-22 -21.5 44 48.4" width="66" height="73" aria-hidden="true">
                    <FileEgg at={one.file!.at} shapes={[one.file!.shape]} places={[{ id: "here", drive: its?.store?.cloud && driveOf(its.store.cloud) }]} drill={one.file!.drill} nth={one.file!.nth ?? 0} fresh={false} size={one.bytes} stored={one.file!.copy} look={one.file} />
                  </svg>
                  <span>{one.file!.at ? day(one.file!.at) : <b data-keep>{one.name}</b>}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {shelves.size > 0 && <p className={styles.legend}>{SHAPES.map(([shape, text]) => <span key={shape}><Tiny of={shape} />{text}</span>)}</p>}
      {its && !entries.length && !pane.busy && <p className={page.empty}>{pane.search.word ? "찾은 것 없음" : "비어 있음"}</p>}
      {pane.problem && <p className={page.empty} role="alert">{pane.problem}</p>}
      {!its && !pane.problem && <p className={page.empty}>여는 중</p>}
      {next && <div ref={end} className={page.wait}>여는 중</div>}
    </div>
  );
}
