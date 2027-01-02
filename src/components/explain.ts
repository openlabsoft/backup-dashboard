import type { FormEvent, MouseEvent } from "react";
import { announce, settle } from "./Bubble";
import { tr } from "@/i18n";

let close: (() => void) | undefined;

// A short message in the top layer, including inside a modal. It takes no space in the form.
export function explain(at: HTMLElement, reason: string, duration = 2000, maxWidth?: number, failed = false) {
  explainText(at, reason.split("\n").map(tr).join("\n"), duration, maxWidth, failed);
}

// Use for a localized message containing a literal name that must not be translated.
export function explainText(at: HTMLElement, text: string, duration = 2000, maxWidth?: number, failed = false) {
  const note = noteFor(at);
  note.textContent = text;
  if (failed) note.style.color = "var(--failed)";
  if (text.includes("\n")) note.style.whiteSpace = "pre-line";
  if (maxWidth) {
    const room = Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right);
    note.style.maxWidth = Math.min(maxWidth, room - 16) + "px";
    note.style.textWrap = "balance";
  }
  announce(note, at);
  stay(note, duration);
}

function noteFor(at: HTMLElement) {
  close?.();
  const note = document.createElement("div");
  note.setAttribute("role", "alert");
  note.popover = "manual";
  (at.closest("dialog") ?? document.body).append(note);
  return note;
}

// Until its time is over or something is pressed. follows: what it stands at, which may move meanwhile; any other goes with the first move.
function stay(note: HTMLElement, duration: number, follows?: HTMLElement) {
  let frame = 0;
  const end = () => {
    cancelAnimationFrame(frame);
    clearTimeout(fade);
    clearTimeout(timer);
    window.removeEventListener("resize", end);
    document.removeEventListener("pointerdown", end, true);
    document.removeEventListener("keydown", end, true);
    document.removeEventListener("scroll", end, true);
    note.remove();
    close = undefined;
  };
  const fade = setTimeout(() => { note.dataset.away = "true"; }, duration);
  const timer = setTimeout(end, duration + 300);
  close = end;
  document.addEventListener("pointerdown", end, true);
  document.addEventListener("keydown", end, true);
  if (follows) {
    const follow = () => { if (!follows.isConnected) return end(); settle(note, follows); frame = requestAnimationFrame(follow); };
    frame = requestAnimationFrame(follow);
    return;
  }
  window.addEventListener("resize", end);
  document.addEventListener("scroll", end, true);
}

// At the button that was pressed to save something, and why it was not. It goes along when a box above it unfolds, and stays in view when the page moves to the field that is wrong.
export function notSaved(at: HTMLElement | null | undefined, reason: string) {
  if (!at) return;
  const note = noteFor(at), head = document.createElement("strong"), why = document.createElement("span"), title = tr("저장 안 됨");
  note.dataset.unsaved = "true";
  head.textContent = title;
  why.textContent = tr(reason).replace(`${title}: `, "");
  note.append(head, why);
  announce(note, at);
  stay(note, 5000, at);
}

type Reason = string | false | undefined | null;
export type ButtonState = "busy" | "unavailable";

// Empty collections and already satisfied actions need feedback but no warning.
// Keep exact message keys: a missing permission or prerequisite is still a restriction.
const nothingToDo = new Set([
  "비어 있음", "제거할 테스트 없음", "테스트 기록 없음", "등록된 백업 없음", "백업 파일 없음", "테스트할 백업 파일 없음",
  "지울 파일 없음", "지울 기록 없음", "성공한 백업 없음", "시작할 가상 백업 없음",
  "이전 기간 기록 없음", "최신 기간 표시 중", "오늘 표시 중", "복사 중이 아님", "이미 있음", "열려 있음", "중지 완료", "완료",
]);

export function statusProps(reason: Reason, state: ButtonState) {
  if (!reason || (state === "unavailable" && nothingToDo.has(reason))) return {};
  return { "aria-description": tr(reason) };
}

// Spread on a button. Only allow an action to continue when the status is informational.
export function buttonState(reason: Reason, state: ButtonState, allowAction = false) {
  if (!reason) return {};
  return { ...statusProps(reason, state), ...feedback(reason, allowAction) };
}

function feedback(reason: string, allowAction: boolean) {
  return { onClickCapture: (e: MouseEvent<HTMLElement>) => {
    if (!allowAction) {
      e.preventDefault();
      e.stopPropagation();
    }
    explain(e.currentTarget, reason);
  } };
}

export function block(reason: Reason, busy = false) {
  return buttonState(reason, busy ? "busy" : "unavailable");
}

export function missing(field: HTMLInputElement | null) {
  if (!field) return;
  field.focus();
  explain(field, "빈칸");
}

// The same for a form that saves: of its fields the first one that is wrong.
export function unsaved(e: FormEvent<HTMLFormElement>) {
  const field = e.target;
  if (!(field instanceof HTMLInputElement)) return;
  e.preventDefault();
  if (field !== e.currentTarget.querySelector("input:invalid")) return;
  field.focus();
  const { valueMissing, rangeOverflow, rangeUnderflow } = field.validity;
  notSaved(field, valueMissing ? "빈칸" : rangeOverflow || rangeUnderflow ? `${field.min}에서 ${field.max} 사이` : field.validationMessage);
}

// The browser reports every invalid field. Announce and focus just the first.
export function invalid(e: FormEvent<HTMLFormElement>) {
  const field = e.target;
  if (!(field instanceof HTMLInputElement) || !field.validity.valueMissing) return;
  e.preventDefault();
  if (field === e.currentTarget.querySelector(":invalid")) missing(field);
}
