import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ExplorePage } from "@/lib/explore-types";
import { ask } from "../ask";
import { OWN } from "../me";
import styles from "./Home.module.css";
import { fillPin, movePin, pin, type Place, placeOf, unpin, useOften, usePins, visit } from "./kept";
import { idOf } from "./pane";
import { Folder, Glyph } from "./signs";
import { useExplorer } from "./state";
import { Row } from "./Tree";

// A folder that was dropped here tells only what it is called: where it lies is asked for.
export type Pinned = { pc: string; path: string; name: string };
const learn = (one: Place) => ask<ExplorePage>("/api/explore/list", "POST", { path: one.path }, one.pc).then((page) => fillPin(placeOf(one.pc, page)), () => { /* as it was told */ });

export function pinAt(one: Pinned) { pin(one); void learn(one); }

// At the top of the tree, below the start page: the folders that were pinned, and those that are used often.
export default function Pins() {
  const { pane } = useExplorer(), pins = usePins(), often = useOften();
  const { page, pc } = pane, open = page && pc !== OWN && pane.spot.kind === "folder" && page.up !== null && page.store?.path !== page.path ? idOf(pc, page.path) : "";
  const count = useEffectEvent(() => { if (page && !page.zip) visit(placeOf(pc, page)); });
  useEffect(() => { if (open) count(); }, [open]);
  useEffect(() => {
    const dropped = (e: Event) => { const { pc, path, name } = (e as CustomEvent<Pinned>).detail; pinAt({ pc, path, name }); };
    addEventListener("explorer-pin", dropped);
    return () => removeEventListener("explorer-pin", dropped);
  }, []);

  // The order is changed by dragging a line up or down, or with Alt and the arrow keys.
  const box = useRef<HTMLDivElement>(null), held = useRef(false), [drag, setDrag] = useState<{ from: number; to: number }>();
  const lines = () => [...box.current!.querySelectorAll<HTMLElement>("[data-pin-row]")];
  function take(e: React.PointerEvent, from: number) {
    if (e.button || (e.target as Element).closest("[data-pinned]")) return;
    e.stopPropagation();
    const start = e.clientY, rows = lines().map((line) => line.getBoundingClientRect()), id = e.pointerId;
    let to = from, moved = false;
    held.current = false;
    const move = (at: PointerEvent) => {
      if (at.pointerId !== id || (!moved && Math.abs(at.clientY - start) < 6)) return;
      moved = true;
      to = rows.filter((row, i) => i !== from && at.clientY > row.top + row.height / 2).length;
      setDrag({ from, to });
    };
    const end = (at?: Event) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      removeEventListener("keydown", stop, true);
      setDrag(undefined);
      held.current = moved; // the press that ends it opens nothing
      if (moved && at?.type === "pointerup" && to !== from) movePin(from, to);
      setTimeout(() => { held.current = false; });
    };
    const stop = (at: KeyboardEvent) => { if (at.key === "Escape") { at.stopPropagation(); end(); } };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    addEventListener("keydown", stop, true);
  }
  function keys(e: React.KeyboardEvent, from: number) {
    const by = e.altKey ? { ArrowDown: 1, ArrowUp: -1 }[e.key] : undefined, to = from + (by ?? 0);
    if (!by) return;
    e.preventDefault();
    if (to < 0 || to >= pins.length) return;
    movePin(from, to);
    requestAnimationFrame(() => lines()[to]?.querySelector<HTMLElement>("button:not([data-pinned])")?.focus());
  }
  return (
    <div ref={box} className={styles.pins} data-pin>
      {(pins.length > 0 || often.length > 0) && <hr />}
      {!pins.length && <p className={styles.free}><Glyph of="pin" size={14} />고정</p>}
      {pins.map((one, i) => (
        <div key={idOf(one.pc, one.path)} data-pin-row data-held={drag?.from === i || undefined} data-mark={drag && drag.to === i && drag.to !== drag.from ? (drag.to > drag.from ? "below" : "above") : undefined}
          onPointerDownCapture={(e) => take(e, i)} onKeyDown={(e) => keys(e, i)} onDragStart={(e) => e.preventDefault()}
          onClickCapture={(e) => { if (held.current) { e.preventDefault(); e.stopPropagation(); } }}>
          <Line of={one} pinned />
        </div>
      ))}
      {often.map((one) => <Line key={idOf(one.pc, one.path)} of={one} />)}
    </div>
  );
}
const Line = ({ of, pinned }: { of: Place; pinned?: boolean }) => <Row level={0} spot={{ kind: "folder", pc: of.pc, path: of.path }} cloud={of.cloud} sign={<Folder size={18} />} name={of.name} end={<PinButton of={of} pinned={pinned} />} />;

export function PinButton({ of, pinned }: { of: Place; pinned?: boolean }) {
  const text = pinned ? "고정 해제" : "고정";
  return <button type="button" className={styles.pin} data-pinned={pinned ? "yes" : "no"} aria-label={text} title={text} onClick={(e) => { e.stopPropagation(); if (pinned) unpin(of); else pin(of); }}><Glyph of="pin" size={14} /></button>;
}
