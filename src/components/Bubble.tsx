import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import styles from "./Bubble.module.css";

// Puts the speech bubble over what was pressed, or under it when there is no room. It is a popover, so that nothing cuts it off.
const PRESSED = '[aria-expanded="true"]';
export function settle(bubble: HTMLElement | null, frame: HTMLElement | null, at = "", below = false) {
  const box = (at ? frame?.querySelector(at) : frame)?.getBoundingClientRect(); // without `at`: over the frame itself
  if (!bubble || !box) return;
  if (bubble instanceof HTMLDialogElement) {
    // A scrollable picker can fit its contents on the larger side of the button.
    if (!at) bubble.style.setProperty("--anchor-room", `${Math.max(box.top, window.innerHeight - box.bottom) - 24}px`);
    if (!bubble.open) {
      // Focus moves on showModal. Start in view so the browser doesn't scroll to the page origin.
      bubble.style.top = `${window.scrollY}px`;
      bubble.showModal();
    }
  } else if (!bubble.matches(":popover-open")) bubble.showPopover();
  const { offsetWidth: width, offsetHeight: height } = bubble;
  const page = Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right); // the room kept for a scrollbar is not in the first
  const middle = box.left + box.width / 2;
  const left = Math.max(8, Math.min(middle - width / 2, page - width - 8));
  const over = box.top >= height + 20, room = box.bottom + height + 20 <= window.innerHeight;
  const under = !over || (below && room);
  bubble.toggleAttribute("data-under", under);
  bubble.style.left = `${left + window.scrollX}px`;
  const top = under ? box.bottom + 14 : box.top - height - 14;
  bubble.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8)) + window.scrollY}px`;
  bubble.style.setProperty("--tail", `${Math.max(18, Math.min(middle - left, width - 18))}px`);
}

// Puts a card next to a box: under it, over it, or where there is room. Without a box in the middle.
export function place(card: HTMLElement, box?: DOMRect) {
  const { offsetWidth: width, offsetHeight: height } = card;
  const page = document.documentElement;
  const within = (at: number, most: number) => Math.max(12, Math.min(at, most - 28));
  const top = !box ? page.clientHeight * 0.4 - height / 2 : box.bottom + height + 34 < page.clientHeight ? box.bottom + 22 : box.top - height - 22;
  card.style.left = `${within(box ? box.left + box.width / 2 - width / 2 : page.clientWidth / 2 - width / 2, page.clientWidth - width)}px`;
  card.style.top = `${within(top, page.clientHeight - height)}px`;
}

// Coordinate information only. Never dismiss a confirmation or an action form.
let dismiss: (() => void) | undefined;
export function useInformation(open: boolean, close: () => void) {
  const latest = useRef(close);
  useLayoutEffect(() => { latest.current = close; });
  useEffect(() => {
    if (!open) return;
    dismiss?.();
    const hide = () => latest.current();
    dismiss = hide;
    return () => { if (dismiss === hide) dismiss = undefined; };
  }, [open]);
}

// What tells more about something small that was pressed. `frame` holds the things to press; the one that is open says so with aria-expanded.
export default function Bubble({ info, frame, at = PRESSED, below, confirm, followSize, onClose, children }: { info?: boolean; followSize?: boolean; at?: string; confirm?: string; frame: RefObject<HTMLElement | null>; below?: boolean; onClose: () => void; children: React.ReactNode }) {
  useInformation(!!info, onClose);
  const bubble = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  // After every drawing: the page can grow above it while a backup runs.
  useLayoutEffect(() => { close.current = onClose; settle(bubble.current, frame.current, at, below); });
  useEffect(() => {
    const follow = () => settle(bubble.current, frame.current, at, below);
    const observer = followSize ? new ResizeObserver(follow) : undefined;
    if (bubble.current) observer?.observe(bubble.current);
    // A modal above this bubble owns its clicks and Escape, even when it is a sibling.
    const covered = (e: Event) => {
      const modal = e.target instanceof Element && e.target.closest("dialog:modal");
      return modal && !modal.contains(bubble.current);
    };
    const away = (e: PointerEvent) => { const to = e.target as Element; if (!confirm && !covered(e) && !bubble.current?.contains(to) && !(at === PRESSED && frame.current?.contains(to) && to.closest("[aria-expanded]"))) close.current(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && !confirm && !covered(e)) { e.preventDefault(); close.current(); } };
    window.addEventListener("resize", follow);
    document.addEventListener("scroll", follow, true);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", follow);
      document.removeEventListener("scroll", follow, true);
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [frame, at, below, confirm, followSize]);
  const attach = (node: HTMLElement | null) => { bubble.current = node; };
  if (confirm) return (
    <dialog ref={attach} className={styles.bubble} data-confirm aria-label={confirm}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const box = e.currentTarget.getBoundingClientRect();
        if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) onClose();
      }}>{children}</dialog>
  );
  return <div ref={attach} className={styles.bubble} popover="manual" role="status">{children}</div>;
}

const speech = `${styles.bubble} ${styles.says}`;

export function announce(note: HTMLElement, at: HTMLElement) {
  note.className = speech;
  settle(note, at);
}

// Something small says a line by itself. `away`: it fades. It is only there to be seen: it takes no clicks and is not read out.
export function Says({ frame, at, away, children }: { frame: RefObject<HTMLElement | null>; at: string; away?: boolean; children: React.ReactNode }) {
  const bubble = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => settle(bubble.current, frame.current, at));
  useEffect(() => {
    const follow = () => settle(bubble.current, frame.current, at);
    document.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => { document.removeEventListener("scroll", follow, true); window.removeEventListener("resize", follow); };
  }, [frame, at]);
  return <div ref={bubble} className={speech} data-away={away || undefined} popover="manual" aria-hidden="true">{children}</div>;
}
