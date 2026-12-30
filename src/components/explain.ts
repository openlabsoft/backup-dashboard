import type { FormEvent, MouseEvent } from "react";
import { announce } from "./Bubble";
import { tr } from "@/i18n";

let close: (() => void) | undefined;

// A short message in the top layer, including inside a modal. It takes no space in the form.
export function explain(at: HTMLElement, reason: string) {
  close?.();
  const note = document.createElement("div");
  note.setAttribute("role", "alert");
  note.popover = "manual";
  (at.closest("dialog") ?? document.body).append(note);
  note.textContent = tr(reason);
  announce(note, at);
  const end = () => {
    clearTimeout(fade);
    clearTimeout(timer);
    window.removeEventListener("resize", end);
    document.removeEventListener("pointerdown", end, true);
    document.removeEventListener("keydown", end, true);
    document.removeEventListener("scroll", end, true);
    note.remove();
    close = undefined;
  };
  const fade = setTimeout(() => { note.dataset.away = "true"; }, 2000);
  const timer = setTimeout(end, 2300);
  window.addEventListener("resize", end);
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
  explain(field, "빈칸");
}

// The browser reports every invalid field. Announce and focus just the first.
export function invalid(e: FormEvent<HTMLFormElement>) {
  const field = e.target;
  if (!(field instanceof HTMLInputElement) || !field.validity.valueMissing) return;
  e.preventDefault();
  if (field === e.currentTarget.querySelector(":invalid")) missing(field);
}
