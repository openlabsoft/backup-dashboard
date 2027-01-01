import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import card from "./Eggs.module.css";
import styles from "./Files.module.css";

// Several eggs at once, as in the file lists of Windows and macOS: a box that is drawn from an empty place, Ctrl or Cmd for one more or one less, and Shift for all between two on the same line. A plain press still opens the bubble of an egg.
// An egg is known by data-lies, which tells its file from all others. With a finger the page is scrolled.
const FAR = 6; // px, then it is no press any more
const EDGE = 60, FAST = 18; // px from the edge of the window where the page goes along, and how far for each picture
const EGG = "[data-lies]";
const BUSY = `button, a, input, select, textarea, label, summary, dialog, [popover], [role="button"], ${EGG}`; // has a use of its own
const LINES = [styles.takes, styles.shelf, styles.eggs, styles.stack, card.lies_here].map((name) => `.${name}`).join();
type Point = { x: number; y: number };
const idOf = (egg: Element | null | undefined) => (egg as HTMLElement | null | undefined)?.dataset?.lies;
const MARKED = "eggs-marked"; // in one card: those of the others are cleared
const eggsIn = (box: Element, which: string) => [...box.querySelectorAll<HTMLElement>(which)].filter((egg) => !egg.closest("[inert]"));
const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
const isText = (at: Element) => [...at.childNodes].some((node) => node instanceof Text && node.data.trim());

// `card`: the frame is an open backup card. Only the eggs in the lines of its stores are marked there, by a box that begins in it, and never together with those of another card.
export function useMarks(frame: RefObject<HTMLElement | null>, on: boolean, scope: string, ofCard = false) {
  const [kept, keep] = useState<{ scope: string; ids: string[] }>({ scope, ids: [] }), [drawing, setDrawing] = useState(false);
  const ids = on && kept.scope === scope ? kept.ids : [], box = useRef<HTMLDivElement>(null), now = useRef(ids), last = useRef("");
  useEffect(() => { now.current = ids; });
  const mark = useCallback((next: string[]) => {
    if (same(next, now.current)) return;
    now.current = next;
    keep({ scope, ids: next });
  }, [scope]);
  useEffect(() => {
    const home = frame.current;
    if (!on || !home) return;
    const which = ofCard ? `.${card.lies_here} ${EGG}` : EGG;
    let end: (() => void) | undefined;
    const tell = () => { if (ofCard) window.dispatchEvent(new CustomEvent(MARKED, { detail: home })); };
    // One more or one less, or all between the last one and this one. Whatever is folded away is not there to be marked.
    const choose = (egg: Element, adds: boolean, all: boolean) => {
      const id = idOf(egg)!, was = now.current;
      tell();
      if (!all) {
        last.current = id;
        return mark(was.includes(id) ? was.filter((one) => one !== id) : [...was, id]);
      }
      const line = [...new Set(eggsIn(egg.closest(LINES) ?? home, which).map((one) => idOf(one)!))], from = line.indexOf(last.current), to = line.indexOf(id);
      // On another line it begins anew there.
      if (from < 0) last.current = id;
      const some = from < 0 ? [id] : line.slice(Math.min(from, to), Math.max(from, to) + 1);
      mark(adds ? [...new Set([...was, ...some])] : some);
    };
    const eggAt = (e: Event) => { const egg = (e.target as Element).closest(which); return egg && home.contains(egg) ? egg : null; };
    const click = (e: MouseEvent) => {
      const egg = eggAt(e), adds = e.ctrlKey || e.metaKey;
      if (!egg) return;
      if (!adds && !e.shiftKey) { last.current = idOf(egg)!; return; }
      e.preventDefault();
      e.stopPropagation(); // no bubble opens
      choose(egg, adds, e.shiftKey);
    };
    const press = (e: KeyboardEvent) => {
      const egg = eggAt(e), adds = e.ctrlKey || e.metaKey;
      if (!egg || (e.key !== "Enter" && e.key !== " ") || (!adds && !e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      choose(egg, adds, e.shiftKey);
    };
    const down = (e: PointerEvent) => {
      const target = e.target as Element, inside = home.contains(target);
      if (e.button || e.pointerType === "touch" || !(target instanceof Element) || (!inside && !ofCard && !target.contains(home)) || target.closest(BUSY) || !home.checkVisibility() || e.clientX >= document.documentElement.clientWidth) return;
      if (ofCard && !inside) { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) mark([]); return; }
      const from: Point = { x: e.clientX + scrollX, y: e.clientY + scrollY }, at: Point = { x: e.clientX, y: e.clientY };
      const words = isText(target), was = now.current, base = e.ctrlKey || e.metaKey || e.shiftKey ? was : [];
      const seen = new Map<string, DOMRect[]>(); // where they are on the page, also of those that are scrolled out of reach meanwhile
      let held = false, picture = 0;
      const draw = () => {
        picture = 0;
        const by = at.y < EDGE ? at.y - EDGE : at.y > innerHeight - EDGE ? at.y - innerHeight + EDGE : 0;
        if (by) window.scrollBy({ top: Math.max(-1, Math.min(1, by / EDGE)) * FAST, behavior: "instant" });
        const x = at.x + scrollX, y = at.y + scrollY, left = Math.min(x, from.x), top = Math.min(y, from.y), right = Math.max(x, from.x), bottom = Math.max(y, from.y);
        if (box.current) Object.assign(box.current.style, { left: `${left - scrollX}px`, top: `${top - scrollY}px`, width: `${right - left}px`, height: `${bottom - top}px` });
        const fresh = new Map<string, DOMRect[]>();
        for (const egg of eggsIn(home, which)) {
          const { x, y, width, height } = (egg.querySelector("svg") ?? egg).getBoundingClientRect();
          if (width) fresh.set(idOf(egg)!, [...fresh.get(idOf(egg)!) ?? [], new DOMRect(x + scrollX, y + scrollY, width, height)]);
        }
        for (const [id, all] of fresh) seen.set(id, all);
        const hit = [...seen].filter(([, all]) => all.some((r) => r.left < right && r.right > left && r.top < bottom && r.bottom > top)).map(([id]) => id);
        mark([...new Set([...base, ...hit])]);
        if (by) schedule();
      };
      const schedule = () => { if (held && !picture) picture = requestAnimationFrame(draw); };
      const move = (e: PointerEvent) => {
        at.x = e.clientX;
        at.y = e.clientY;
        if (!held) {
          if (Math.hypot(at.x + scrollX - from.x, at.y + scrollY - from.y) < FAR) return;
          if (words) return stop(); // it marks the words
          held = true;
          setDrawing(true);
          tell();
        }
        schedule();
      };
      const stop = () => {
        end = undefined;
        cancelAnimationFrame(picture);
        for (const [name, what] of all) window.removeEventListener(name, what as EventListener, true);
        if (held) setDrawing(false);
      };
      const up = () => {
        if (held) {
          cancelAnimationFrame(picture);
          draw();
          // The press that ends it is none on what is there.
          const quiet = (e: MouseEvent) => { e.stopPropagation(); e.preventDefault(); };
          window.addEventListener("click", quiet, { capture: true, once: true });
          setTimeout(() => window.removeEventListener("click", quiet, true));
        } else mark(base);
        stop();
      };
      const miss = () => { if (held) mark(was); stop(); };
      const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); miss(); } };
      const all = [["pointermove", move], ["pointerup", up], ["pointercancel", miss], ["scroll", schedule], ["resize", schedule], ["keydown", key], ["blur", (e: Event) => { if (e.target === window) miss(); }]] as const;
      for (const [name, what] of all) window.addEventListener(name, what as EventListener, true);
      end = stop;
    };
    // No words are marked by a box, or by Shift on an egg. What had the focus loses it all the same.
    const quiet = (e: MouseEvent) => {
      if (end && !isText(e.target as Element)) { (document.activeElement as HTMLElement | null)?.blur?.(); e.preventDefault(); } else if (e.shiftKey && eggAt(e)) e.preventDefault();
    };
    // Whatever is open closes first.
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && now.current.length && !(e.target as Element).closest?.("dialog, input, select, textarea") && !document.querySelector("dialog[open]")) mark([]); };
    const other = (e: Event) => { if (ofCard && (e as CustomEvent).detail !== home) mark([]); };
    // One that went behind the "+" of its line meanwhile does not go along unseen.
    const lift = () => { if (ofCard && now.current.length) { const seen = new Set(eggsIn(home, which).map(idOf)); mark(now.current.filter((id) => seen.has(id))); } };
    home.addEventListener("click", click, true);
    home.addEventListener("pointerdown", lift, true);
    window.addEventListener(MARKED, other);
    home.addEventListener("keydown", press, true);
    document.addEventListener("pointerdown", down);
    document.addEventListener("mousedown", quiet);
    window.addEventListener("keydown", escape);
    return () => {
      home.removeEventListener("click", click, true);
      home.removeEventListener("pointerdown", lift, true);
      window.removeEventListener(MARKED, other);
      home.removeEventListener("keydown", press, true);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("mousedown", quiet);
      window.removeEventListener("keydown", escape);
      end?.();
    };
  }, [frame, on, mark, ofCard]);
  const shown = <>
    {ids.length > 0 && <style>{`${ids.map((id) => `${ofCard ? `#${CSS.escape(scope)} .${card.lies_here}` : `.${styles.files}`} [data-lies="${CSS.escape(id)}"]`).join()}{--mark-dim:0.5;--mark-line:var(--accent);--mark-fill:color-mix(in srgb,var(--accent) 16%,transparent)}`}</style>}
    {drawing && createPortal(<div ref={box} className={styles.box} aria-hidden="true" />, document.body)}
  </>;
  return { ids, mark, shown };
}
