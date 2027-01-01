import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { explain } from "../explain";
import { Glyph } from "./signs";
import styles from "./Menus.module.css";

// A menu of the right button. "line": a line between two parts. no: why it cannot be done now; on: chosen now, and undefined where nothing is chosen; more: another menu beside it; letter: the key that chooses it while the menu is open.
export type Item = { id: string; text: React.ReactNode; sign?: React.ReactNode; keys?: string; letter?: string; no?: string; bad?: boolean; on?: boolean; more?: (Item | "line")[]; act?: () => void };
type Box = { left: number; right: number; top: number; bottom: number };
const GAP = 8; // px that stay free at the edges of the window

// In the top layer, so that nothing cuts it off. beside: it stands next to this line of another menu; otherwise at the pointer.
export default function Menu({ items, at, beside, label, onClose, onBack }: { items: (Item | "line")[]; at: Box; beside?: boolean; label: string; onClose: () => void; onBack?: () => void }) {
  const ref = useRef<HTMLDivElement>(null), [below, setBelow] = useState<{ id: string; at: Box; keys: boolean }>(), wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { left, right, top, bottom } = at;
  useLayoutEffect(() => {
    const menu = ref.current!;
    if (!menu.matches(":popover-open")) menu.showPopover();
    const { offsetWidth: w, offsetHeight: h } = menu, wide = document.documentElement.clientWidth, high = innerHeight, rtl = document.documentElement.dir === "rtl";
    const after = beside ? right - 2 : right, before = beside ? left - w + 2 : left - w;
    const x = rtl ? (before >= GAP ? before : after) : after + w <= wide - GAP ? after : before;
    const y = beside ? top - 7 : bottom;
    menu.style.left = `${Math.max(GAP, Math.min(x, wide - w - GAP))}px`;
    menu.style.top = `${Math.max(GAP, Math.min(y, high - h - GAP))}px`;
  }, [left, right, top, bottom, beside, items.length]);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null, menu = ref.current!;
    if (!beside) menu.focus();
    if (beside) return;
    const away = (e: Event) => { if (!(e.target instanceof Element && e.target.closest("[data-menu]"))) close(); };
    const gone = () => close();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("scroll", away, true);
    addEventListener("resize", gone);
    addEventListener("blur", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("scroll", away, true);
      removeEventListener("resize", gone);
      removeEventListener("blur", gone);
      if (!document.activeElement || document.activeElement === document.body || menu.contains(document.activeElement)) from?.focus({ preventScroll: true });
    };
  }, [beside]);
  useEffect(() => () => clearTimeout(wait.current), []);

  const lines = () => [...ref.current!.querySelectorAll<HTMLElement>(":scope > button")];
  const unfold = (id: string, line: HTMLElement, keys: boolean) => setBelow({ id, at: line.getBoundingClientRect(), keys });
  function press(one: Item, line: HTMLElement, keys = false) {
    if (one.no) return explain(line, one.no);
    if (one.more) return unfold(one.id, line, keys);
    onClose();
    one.act?.();
  }
  function key(e: React.KeyboardEvent) {
    e.stopPropagation();
    // By the place of the key: with Korean letters it has another name. Those of the menu beside it too, which the pointer may have opened.
    const its = e.ctrlKey || e.altKey || e.metaKey ? undefined : [...items, ...(items.find((one): one is Item => one !== "line" && one.id === below?.id)?.more ?? [])].find((one): one is Item => one !== "line" && !!one.letter && e.code === `Key${one.letter}`);
    if (its && !its.no) { e.preventDefault(); onClose(); return its.act?.(); }
    const all = lines(), now = all.indexOf(document.activeElement as HTMLElement), rtl = document.documentElement.dir === "rtl", into = rtl ? "ArrowLeft" : "ArrowRight", out = rtl ? "ArrowRight" : "ArrowLeft";
    const to = { ArrowDown: now + 1, ArrowUp: now < 0 ? all.length - 1 : now - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); setBelow(undefined); all[(to + all.length) % all.length]?.focus(); } else if (e.key === "Escape" || e.key === out) { e.preventDefault(); if (onBack) onBack(); else if (e.key === "Escape") onClose(); } else if (e.key === "Tab") { e.preventDefault(); onClose(); } else if (e.key === into && now >= 0) { const one = items.filter((its) => its !== "line")[now]; if (one.more && !one.no) { e.preventDefault(); unfold(one.id, all[now], true); } }
  }
  // What the pointer rests on is chosen; the menu beside it opens after a moment.
  function rest(one: Item, line: HTMLElement) {
    line.focus({ preventScroll: true });
    clearTimeout(wait.current);
    wait.current = setTimeout(() => { if (one.more && !one.no) unfold(one.id, line, false); else setBelow(undefined); }, 140);
  }
  return (
    <div ref={ref} popover="manual" data-menu role="menu" aria-label={label} tabIndex={-1} className={styles.menu} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      {items.map((one, i) => (one === "line" ? <hr key={i} /> : (
        <button key={one.id} type="button" role={one.on === undefined ? "menuitem" : "menuitemradio"} tabIndex={-1} aria-checked={one.on} aria-haspopup={one.more ? "menu" : undefined} aria-expanded={one.more ? below?.id === one.id : undefined} aria-disabled={!!one.no || undefined} data-bad={one.bad || undefined} data-off={!!one.no || undefined}
          onPointerMove={(e) => { if (document.activeElement !== e.currentTarget && !e.currentTarget.contains(document.activeElement)) rest(one, e.currentTarget); }} onClick={(e) => press(one, e.currentTarget, e.detail === 0)}>
          <i>{one.sign}</i><span>{one.text}</span>{one.keys && <kbd data-keep>{one.keys}</kbd>}{one.more && <Glyph of="right" size={13} />}
        </button>
      )))}
      {below && <Below key={below.id} items={items} {...below} onClose={onClose} onBack={() => { const line = lines()[items.filter((one) => one !== "line").findIndex((one) => one.id === below.id)]; setBelow(undefined); line?.focus(); }} />}
    </div>
  );
}
function Below({ items, id, at, keys, onClose, onBack }: { items: (Item | "line")[]; id: string; at: Box; keys: boolean; onClose: () => void; onBack: () => void }) {
  const one = items.find((its): its is Item => its !== "line" && its.id === id), box = useRef<HTMLDivElement>(null);
  // Opened with the keyboard, its first line is chosen at once.
  useEffect(() => { if (keys) box.current?.querySelector<HTMLElement>("button")?.focus(); }, [keys]);
  return one?.more ? <div ref={box} className={styles.below} onPointerMove={(e) => e.stopPropagation()}><Menu items={one.more} at={at} beside label={typeof one.text === "string" ? one.text : ""} onClose={onClose} onBack={onBack} /></div> : null;
}
