import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { tr } from "@/i18n";
import { written, zipOf } from "@/lib/explore-path";
import { explain } from "../explain";
import { Sign } from "../Icon";
import { OWN } from "../me";
import styles from "./Explorer.module.css";
import { cloudOf } from "./clouds";
import type { Menus } from "./menus";
import type { Pane } from "./pane";
import { Glyph } from "./signs";
import { useExplorer } from "./state";
import { inCloud, resolve } from "./typed";

// The way to the folder that is open. A press on the empty place beside it turns it into text, as in the explorer of Windows: what is typed or pasted there opens with Enter. The right button offers the path of this folder, and on one of the names that of the folder there.
export default function WayBox({ pane, children }: { pane: Pane; children: React.ReactNode }) {
  const x = useExplorer(), { menus } = x, { spot, page } = pane, way = useRef<HTMLElement>(null), [typing, setTyping] = useState(false);
  // At the start page it is the PC with the dashboard.
  const pc = spot.kind === "home" ? (x.pcs.find((one) => !one.id) ?? x.pcs[0])?.id ?? "" : spot.pc;
  useEffect(() => { way.current?.scrollTo({ left: way.current.scrollWidth }); }, [page, spot, typing]);
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (x.pane !== pane || pc === OWN || e.defaultPrevented || e.shiftKey || document.querySelector("dialog[open], [role=menu]")) return;
    if (!((e.ctrlKey && !e.altKey && e.code === "KeyL") || (e.altKey && !e.ctrlKey && e.code === "KeyD"))) return;
    e.preventDefault();
    setTyping(true);
  });
  useEffect(() => { const on = (e: KeyboardEvent) => key(e); addEventListener("keydown", on); return () => removeEventListener("keydown", on); }, []);

  if (typing) return <Typed pane={pane} pc={pc} onClose={() => setTyping(false)} />;
  return (
    <nav ref={way} className={styles.way} aria-label="현재 위치" data-fixed={pc === OWN || undefined} onClick={(e) => { if (pc !== OWN && !(e.target as Element).closest("button, [data-role]")) setTyping(true); }}
      onContextMenu={(e) => { if (!e.isDefaultPrevented()) menus.show(e, [...(spot.kind === "folder" ? menus.address(e.currentTarget, spot.pc, spot.path, cloudOf(page)) : []), ...(pc === OWN ? [] : [{ id: "type", text: "경로 입력", sign: <Glyph of="pen" />, keys: "Ctrl+L", act: () => setTyping(true) }])]); }}>
      {children}<i className={styles.room} />
    </nav>
  );
}

// For the name of a folder in it.
export const stepMenu = (menus: Menus, { pc, page }: Pane, path: string, name: string) => ({ onContextMenu: (e: React.MouseEvent<HTMLElement>) => menus.place(e, { kind: "folder", pc, path }, { name, cloud: cloudOf(page) }) });

function Typed({ pane, pc, onClose }: { pane: Pane; pc: string; onClose: () => void }) {
  const { go, pcName, rootsOf } = useExplorer(), { spot, page } = pane, input = useRef<HTMLInputElement>(null), turn = useRef(0), [busy, setBusy] = useState(false);
  const path = spot.kind === "folder" ? spot.path : "", [text, setText] = useState(() => (!path ? "" : inCloud(zipOf(path)?.zip ?? path) ? page?.way.map((one) => one.name).join("/") ?? "" : written(path)));
  useLayoutEffect(() => { input.current!.focus(); input.current!.select(); }, []);
  useEffect(() => () => { turn.current = -1; }, []);
  async function open() {
    if (busy) return;
    if (!text.trim()) return onClose();
    const mine = ++turn.current;
    setBusy(true);
    try {
      const to = await resolve(text, pc, path, page?.way ?? [], !!rootsOf(pc)?.roots?.drives.some((one) => /^[a-z]:/i.test(one.path)));
      if (mine !== turn.current) return;
      go({ kind: "folder", pc, path: to.path }, to.chosen);
      onClose();
    } catch (e) {
      if (mine !== turn.current) return;
      setBusy(false);
      explain(input.current!.parentElement!, (e as Error).message, 3000, 420, true);
    }
  }
  return (
    <div className={`${styles.way} ${styles.typed}`}>
      <Sign of="pc" /><span data-keep>{pcName(pc)}</span>
      <input ref={input} value={text} aria-label="경로" placeholder={tr("경로 입력")} aria-busy={busy} maxLength={2000} spellCheck={false} autoComplete="off" dir="ltr"
        onChange={(e) => { turn.current++; setBusy(false); setText(e.target.value); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") { e.preventDefault(); void open(); } else if (e.key === "Escape") { e.preventDefault(); onClose(); }
        }}
        onBlur={(e) => { if (document.activeElement !== e.currentTarget) onClose(); /* it stays while another window is looked at, where a path may be copied */ }} />
    </div>
  );
}
