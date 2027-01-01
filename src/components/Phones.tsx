import { useEffect, useMemo, useRef, useState } from "react";
import type { NotifyView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Caption from "./Caption";
import { block, explain } from "./explain";
import Fold from "./Fold";
import { date } from "./format";
import { Sign } from "./Icon";
import PageNumbers from "./PageNumbers";
import look from "./Phones.module.css";
import { copy } from "./copy";
import Steady from "./Steady";
import { qr } from "./qr";

const PHONES_PER_PAGE = 10;
const BIGGEST = 100_000; // letters: such a file has about 2,400

// The key file of the service account. What is in it is only sent on, and never comes back.
export function KeyFile({ has, children }: { has: boolean; children: React.ReactNode }) {
  const [name, setName] = useState("");
  const text = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.field}>
      <div className={`${styles.head} ${look.keyHead}`}><label htmlFor="notify-key"><Caption text="파이어베이스 계정 키 파일" example={has ? "저장되어 있음" : ""} /></label>{children}</div>
      <div className={look.file}>
        <span aria-hidden="true"><Sign of="folder" />찾아보기</span>
        <em dir="auto" data-empty={!name || undefined} title={name || undefined}>{name || ".json"}</em>
        <input id="notify-key" data-secret="" type="file" accept=".json,application/json" required={!has} onChange={(e) => {
          const at = e.currentTarget, file = at.files?.[0], into = text.current!;
          into.value = "";
          setName(file?.name ?? "");
          if (!file) return;
          if (file.size > BIGGEST) { at.value = ""; setName(""); return explain(at, "파이어베이스 계정 키 파일이 아님"); }
          void file.text().then((read) => { into.value = read; });
        }} />
        <input ref={text} type="hidden" name="key" data-secret="" />
      </div>
    </div>
  );
}

function openApp(button: HTMLElement, text: string) {
  const before = location.href;
  const fallback = new URL(before);
  fallback.hash = "phone-app-missing";
  const missing = () => {
    if (location.href !== fallback.href) return;
    history.replaceState(history.state, "", before);
    explain(button, "앱이 설치되지 않음");
  };
  window.addEventListener("hashchange", missing, { once: true });
  window.setTimeout(() => window.removeEventListener("hashchange", missing), 10000);
  try {
    location.replace("intent://pair#Intent;scheme=backupdashboard;package=com.openlabsoft.backupdashboard;" +
      "S.qr=" + encodeURIComponent(text) + ";S.browser_fallback_url=" + encodeURIComponent(fallback.href) + ";end");
  } catch {
    explain(button, "앱이 설치되지 않음");
  }
}

type Code = { manual: boolean; text: string; url?: string; copied?: boolean; until: number; had: string[] }; // had: the phones that were there before
const markOf = ({ id, at }: NotifyView["phone"]["list"][number]) => `${id} ${at}`;

function Picture({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const grid = qr(text);
    return { size: grid.length + 8, path: grid.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join("") }; // four free ones around it
  }, [text]);
  return <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="연결 QR" shapeRendering="crispEdges"><path d={path} /></svg>;
}

// The phones with the app, and the picture that a new one reads with its camera.
export function Phones({ view: { hasKey, list, run, files, show: status, minutes } }: { view: NotifyView["phone"] }) {
  const [code, setCode] = useState<Code>();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(0);
  const [asked, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const joined = !!code && list.some((one) => !code.had.includes(markOf(one)));
  if (open && joined) setOpen(false); // used up
  const left = code ? Math.max(0, Math.ceil((code.until - now) / 1000)) : 0;
  useEffect(() => {
    if (!open || !left) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open, left]);
  const pages = Math.max(1, Math.ceil(list.length / PHONES_PER_PAGE)), page = Math.min(asked, pages);
  const manual = !!code?.manual;
  const ready = block(busy ? "진행 중" : !hasKey && "저장 후 사용 가능", busy);
  function toggle(button: HTMLElement, mode: "qr" | "code") {
    if (open && manual === (mode === "code")) setOpen(false);
    else void show(button, mode);
  }
  async function show(button: HTMLElement, mode: "qr" | "code" | "app") {
    setBusy(true);
    try {
      const { text, url, left } = await ask<{ text: string; url?: string; left: number }>("/api/phones/code", "POST", { manual: mode === "code" });
      if (!button.isConnected) return;
      if (mode === "app") return openApp(button, text);
      const at = Date.now();
      setNow(at);
      setCode({ manual: mode === "code", text, url, until: at + left, had: list.map(markOf) });
      setOpen(true);
    } catch (e) {
      explain(button, (e as Error).message, 4000, 340);
    } finally { setBusy(false); }
  }
  async function copyCode(current: Code, button: HTMLElement) {
    const copied = await copy(current.text);
    setCode(value => value === current ? { ...current, copied } : value);
    if (!copied && button.isConnected) explain(button, "자동 복사 실패");
  }
  const cut = (button: HTMLElement, id: string) => { setBusy(true); ask(`/api/phones/${id}`, "DELETE").catch((e: Error) => explain(button, e.message)).finally(() => setBusy(false)); };
  return (
    <>
    <div className={look.options} key={String(status) + run + files + minutes}>
      <label className={styles.toggle}>폰에서 상태 보기<input type="checkbox" role="switch" name="show" defaultChecked={status} /></label>
      <label className={styles.toggle}>폰에서 지금 백업<input type="checkbox" role="switch" name="run" defaultChecked={run} /></label>
      <label className={styles.toggle}>폰에서 파일 관리<input type="checkbox" role="switch" name="files" defaultChecked={files} /></label>
      <label>명령 유효 시간<span><input type="number" name="minutes" min={1} required defaultValue={minutes ?? 10} />분</span></label>
    </div>
    <section className={look.phones} aria-label="연결된 폰">
      <h4>
        <span><Sign of="link" />연결된 폰 {list.length > 0 && <b>{list.length}</b>}</span>
        <span className={look.actions}>
          <button type="button" aria-expanded={open && !manual} {...ready} onClick={e => toggle(e.currentTarget, "qr")}>{open && !manual ? "QR 닫기" : "QR 보기"}</button>
          {/Android/i.test(navigator.userAgent) && <button type="button" {...ready} onClick={e => void show(e.currentTarget, "app")}>이 폰 연결</button>}
          <button type="button" aria-expanded={open && manual} {...ready} onClick={e => toggle(e.currentTarget, "code")}>코드로 연결</button>
        </span>
      </h4>
      <Fold open={open} lazy>{code && <div className={look.code}>
        <div className={manual ? look.manual : look.qr} data-over={!left || undefined}>
          {manual ? <code dir="ltr" data-secret="">{left ? code.text : ""}</code> : <Picture text={code.text} />}
          {!left && <button type="button" className={styles.primary} {...block(busy && "진행 중", busy)} onClick={(e) => void show(e.currentTarget, manual ? "code" : "qr")}>{manual ? "새 코드" : "새 QR"}</button>}
        </div>
        <div className={look.details}>
          {manual && <button type="button" className={styles.primary} data-over={!left || undefined} onClick={(e) => void copyCode(code, e.currentTarget)}>
            <Sign of="copy" /><Steady of={["복사", "복사됨"]} now={code.copied ? "복사됨" : "복사"} />
          </button>}
          <dl>
            {!manual && <div><dt>PC 주소</dt><dd>{code.url?.replace("http://", "")}</dd></div>}
            <div><dt>남은 시간</dt><dd role="timer">{left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "0:00"}</dd></div>
          </dl>
        </div>
      </div>}</Fold>
      <ul data-paged={pages > 1 || undefined}>{list.slice((page - 1) * PHONES_PER_PAGE, page * PHONES_PER_PAGE).map(({ id, name, at, leaving, pushOnly }) => (
        <li key={id}><Sign of="phone" /><b title={name}>{name}</b><time dateTime={at}>{leaving ? "해제 중" : pushOnly ? "알림만" : date(Date.parse(at), true)}</time>{!leaving && <button type="button" className={styles.quiet} aria-label={`${name} 연결 끊기`} {...block(busy && "진행 중", busy)} onClick={(e) => cut(e.currentTarget, id)}>연결 끊기</button>}</li>
      ))}</ul>
      <PageNumbers page={page} pages={pages} onPage={setPage} />
    </section>
    </>
  );
}
