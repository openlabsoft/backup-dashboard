import type { MouseEvent } from "react";
import { tr } from "@/i18n";

let close: (() => void) | undefined;

// A short message in the top layer, including inside a modal. It takes no space in the form.
export function explain(at: HTMLElement, reason: string, point?: MouseEvent) {
  close?.();
  const note = document.createElement("div");
  note.setAttribute("role", "alert");
  note.popover = "manual";
  note.style.cssText = "position:fixed;inset:auto;margin:0;box-sizing:border-box;max-width:min(28rem,calc(100vw - 16px));overflow-wrap:anywhere;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--well,#222);color:var(--ink,white);box-shadow:0 3px 16px #0004;font-size:.9rem;pointer-events:none;z-index:2147483647";
  (at.closest("dialog") ?? document.body).append(note);
  note.showPopover?.();
  note.textContent = tr(reason);
  const rect = point?.detail ? { left: point.clientX, top: point.clientY, bottom: point.clientY } : at.getBoundingClientRect();
  note.style.left = Math.max(8, Math.min(rect.left, innerWidth - note.offsetWidth - 8)) + "px";
  note.style.top = Math.max(8, rect.bottom + note.offsetHeight + 14 <= innerHeight ? rect.bottom + 6 : rect.top - note.offsetHeight - 6) + "px";
  const end = () => {
    clearTimeout(timer);
    document.removeEventListener("pointerdown", end, true);
    document.removeEventListener("keydown", end, true);
    document.removeEventListener("scroll", end, true);
    note.remove();
    close = undefined;
  };
  const timer = setTimeout(end, 3500);
  close = end;
  document.addEventListener("pointerdown", end, true);
  document.addEventListener("keydown", end, true);
  document.addEventListener("scroll", end, true);
}

// Stop both the action and the default submit, for keyboard activation too.
export function block(reason: string | false | undefined | null) {
  if (!reason) return {};
  return { onClickCapture: (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    explain(e.currentTarget, reason);
  } };
}

export function missing(field: HTMLInputElement | null) {
  if (!field) return;
  field.focus();
  field.setCustomValidity(tr("빈칸"));
  field.reportValidity();
  field.setCustomValidity("");
}
