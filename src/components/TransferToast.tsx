import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { language, tr } from "@/i18n";
import { ask } from "./ask";
import { stopCleanup } from "./cleanups";
import { explain } from "./explain";
import { at, may, pcNameOf } from "./me";
import { dismiss, showToast, type Transfer, useTransfers } from "./transfers";
import styles from "./TransferToast.module.css";

const LIMIT = 3;

// Confirmation bubbles also use a modal dialog, but do not replace the progress display.
const popupOpen = () => !!document.querySelector("dialog[open]:not([data-confirm])");
function watchPopups(notify: () => void) {
  const observer = new MutationObserver((changes) => {
    if (changes.some((change) => change.target instanceof HTMLDialogElement ||
      [...change.addedNodes, ...change.removedNodes].some((node) => node instanceof Element && (node.matches("dialog") || node.querySelector("dialog"))))) notify();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
  return () => observer.disconnect();
}
const idle = () => () => {};

// A manual popover is in the top layer. Inside a modal it must also be a descendant to stay interactive.
function useLayer() {
  const [layer] = useState(() => Object.assign(document.createElement("div"), { className: styles.toast, popover: "manual" }));
  useLayoutEffect(() => {
    let close: HTMLElement | null = null;
    const fit = () => {
      const edge = close?.getBoundingClientRect(), rect = layer.getBoundingClientRect();
      const overlap = edge && edge.left < rect.right && edge.right > rect.left && edge.top < layer.offsetHeight + 14;
      layer.style.setProperty("top", overlap ? `${edge.bottom + 5}px` : "10px");
    };
    const resize = new ResizeObserver(fit);
    resize.observe(layer);
    const moving = new MutationObserver(fit);
    const place = (dialog = [...document.querySelectorAll<HTMLDialogElement>("dialog:modal")].at(-1)) => {
      const parent = dialog ?? document.body;
      if (layer.parentNode !== parent) parent.append(layer);
      close = dialog?.querySelector("header button[aria-label]") ?? null;
      moving.disconnect();
      if (dialog) moving.observe(dialog, { attributes: true, attributeFilter: ["style"] });
      if (!layer.matches(":popover-open")) layer.showPopover();
      fit();
    };
    const changed = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || target === layer) return;
      if (target instanceof HTMLDialogElement) place(target.open ? target : undefined);
      else if (target.matches(":popover-open") && target.getAttribute("role") !== "alert") {
        layer.hidePopover();
        layer.showPopover();
      }
    };
    const removed = new MutationObserver(() => { if (!layer.isConnected) place(); });
    removed.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("toggle", changed, true);
    window.addEventListener("resize", fit);
    place();
    return () => {
      removed.disconnect();
      moving.disconnect();
      resize.disconnect();
      document.removeEventListener("toggle", changed, true);
      window.removeEventListener("resize", fit);
      layer.remove();
    };
  }, [layer]);
  return layer;
}

function outcome({ ended, kind }: Transfer["copying"]) {
  if (!ended) return "";
  if (kind === "delete" || kind === "download") return ended.text;
  if (kind === "put") return ended.text === "취소됨" ? tr(ended.text) : ended.text;
  if (!ended.good) return ended.text === "취소됨" || ended.text.includes("개 실패") ? tr(ended.text) : `${tr("실패")}  ${tr(ended.text)}`;
  const copied = /^백업 파일 (\d+)개 복사 완료(?:\. (\d+)개는 이미 있음)?$/.exec(ended.text);
  if (!copied) return tr(ended.text);
  return [tr(`${copied[1]}개 복사`), copied[2] && tr(`${copied[2]}개 이미 있음`)].filter(Boolean).join(", ");
}

function Line({ item }: { item: Transfer }) {
  const { copying, source, id, pc } = item;
  const { ended, kind, waiting, away, nth, of } = copying;
  const [showTrack] = useState(() => !ended || !popupOpen());
  const deletes = kind === "delete", fetches = kind === "download", cancelled = ended && !ended.good && (deletes || fetches ? !item.failed : ended.text === "취소됨");
  const failed = ended && !ended.good && !cancelled;
  const percent = ended?.good ? 100 : Math.max(0, Math.min(100, Math.floor(copying.share * 100)));
  const [busy, setBusy] = useState(false);
  const stop = async (button: HTMLButtonElement) => {
    if (!fetches && !may(deletes ? "delete" : "edit")) return explain(button, "권한 없음");
    if (busy) return;
    setBusy(true);
    try {
      if (item.stop) await item.stop();
      else if (deletes) await stopCleanup(pc, id);
      else if (source === "ship" || source === "virtual") await ask("/api/ship/stop", "POST", { id });
      else await ask(at(pc, `/api/jobs/${id}/copies/stop`), "POST");
    } catch (error) {
      if (button.isConnected) explain(button, (error as Error).message);
    } finally { setBusy(false); }
  };
  const name = [!deletes && source !== "virtual" && pc && pcNameOf(pc), source === "many" ? tr(item.name) : item.name].filter(Boolean).join("  ");
  const state = deletes ? "삭제 중" : fetches ? "내려받는 중" : kind === "put" ? "넣는 중" : kind === "move" ? "이동 중" : "복사 중", count = (many: number) => (deletes ? many.toLocaleString(language) : many);
  return (
    <div className={styles.line} data-failed={failed || undefined}>
      <div className={styles.info}>
        {!ended && <strong>{state}</strong>}
        <b title={name} data-keep>{name}</b>
        <span title={copying.to} data-keep>{copying.to}</span>
        {ended ? <strong role="status">{outcome(copying)}</strong> : <small>{(waiting || away) && <span>{away ? "다시 연결 대기 중" : "차례 기다림"}</span>}{count(nth)}/{count(of)}{"\u2003"}{percent}%</small>}
      </div>
      {!ended ? <button type="button" aria-busy={busy} onClick={(e) => void stop(e.currentTarget)}>취소</button>
        : failed && <button type="button" onClick={() => dismiss(item)}>닫기</button>}
      {!failed && showTrack && <div className={styles.track} role="progressbar" aria-label={name} aria-valuenow={percent}><div style={{ width: `${percent}%` }} /></div>}
    </div>
  );
}

function Stack({ rows, leaving }: { rows: Transfer[]; leaving: boolean }) {
  const layer = useLayer();
  const [expanded, expand] = useState(false);
  const extra = rows.length - LIMIT;
  return createPortal(<div className={styles.card} data-away={leaving || undefined} inert={leaving}>
    <div className={styles.scroll}>
      {rows.slice(0, LIMIT).map((item) => <Line key={item.key} item={item} />)}
      {extra > 0 && <div className={styles.more} aria-hidden={!expanded} inert={!expanded}><div>
        {rows.slice(LIMIT).map((item) => <Line key={item.key} item={item} />)}
      </div></div>}
    </div>
    {extra > 0 && <button type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>{expanded ? "접기" : `외 ${extra}개 더`}</button>}
  </div>, layer);
}

export default function TransferToast() {
  const all = useTransfers();
  const popup = useSyncExternalStore(all.length ? watchPopups : idle, popupOpen);
  const rows = useMemo(() => all.filter((item) => showToast(item) && (!popup || item.copying.ended || item.source === "many")), [all, popup]);
  const [previous, setPrevious] = useState(rows);
  useEffect(() => {
    if (rows.length || !previous.length) return;
    const timer = setTimeout(() => setPrevious(rows), 230);
    return () => clearTimeout(timer);
  }, [rows, previous]);
  if ((rows.length || popup) && rows !== previous) setPrevious(rows);
  return previous.length ? <Stack rows={previous} leaving={!rows.length} /> : null;
}
