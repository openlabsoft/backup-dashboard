import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { NotifyView, PhoneLink } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Arrow from "./Arrow";
import Caption from "./Caption";
import { block, explain } from "./explain";
import Fold from "./Fold";
import { date, hour } from "./format";
import { Sign } from "./Icon";
import PageNumbers from "./PageNumbers";
import PhoneCan from "./PhoneCan";
import look from "./Phones.module.css";
import type { PhoneRoad } from "@/lib/phone-way";
import { FIREBASE_KEYS } from "./places";
import { copy } from "./copy";
import Steady from "./Steady";
import { qr } from "./qr";

const PHONES_PER_PAGE = 10;
export const NOT_SET = { cloud: "파이어베이스 계정 키 파일 필요", ip: "내부 IP 연결 꺼짐", own: "커스텀 IP 연결 필요", web: "도메인 연결 필요" };
const BIGGEST = 100_000; // letters: such a file has about 2,400

const LINK = { none: "연동 안 됨", ok: "연동됨", bad: "연동 실패", unknown: "확인 못 함", asking: "확인 중" };
type Link = Omit<PhoneLink, "state"> & { state: keyof typeof LINK };

// Whether Google takes the key that is saved: asked when the window opens, and again for another key.
// good: that was just found out, when it was saved.
export function useLink(has: boolean, round: number, good: boolean): Link {
  const [found, setFound] = useState<PhoneLink & { round: number }>();
  useEffect(() => {
    if (!has || good) return;
    let here = true;
    const said = (link: PhoneLink) => { if (here) setFound({ ...link, round }); };
    ask<PhoneLink>("/api/notify/phone/check", "POST").then(said, (e: Error) => said({ state: "unknown", why: e.message }));
    return () => { here = false; };
  }, [has, round, good]);
  return !has ? { state: "none", why: "키 파일이 없으면 파이어베이스로 연결 불가" } : good ? { state: "ok" } : found?.round === round ? found : { state: "asking" };
}

// The key file of the service account. What is in it is only sent on, and never comes back; its name does.
// Once Google takes it, one line is enough, and the field comes back to set another one. The saved one counts until then.
export function KeyFile({ has, file, link, round, onLinked }: { has: boolean; file: string; link: Link; round: number; onLinked: (state: PhoneLink["state"]) => void }) {
  const [name, setName] = useState("");
  const [again, setAgain] = useState(false);
  const [said, setSaid] = useState<{ text: string; ask?: boolean }>(), [linking, setLinking] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  async function connect(sure = false) {
    const chosen = pick.current?.files?.[0];
    if (!chosen) return;
    setLinking(true);
    setSaid(undefined);
    try {
      const { state, why = "" } = await ask<PhoneLink>("/api/notify/phone/link", "POST", { key: await chosen.text(), file: chosen.name, sure });
      if (state === "ok" || sure) onLinked(state);
      else setSaid({ text: why, ask: true });
    } catch (e) { setSaid({ text: (e as Error).message }); } finally { setLinking(false); }
  }
  const [known, setKnown] = useState(round);
  if (known !== round) { setKnown(round); setName(""); setAgain(false); setSaid(undefined); } // just saved
  const state = <span className={look.link} data-link={link.state} role="status">{LINK[link.state]}</span>, why = link.why && <p className={look.why} data-link={link.state}>{link.why}</p>;
  if (has && !again && link.state !== "bad") return (
    <div className={styles.field}>
      <div className={look.linked}><b>파이어베이스</b>{state}{file ? <Middle text={file} /> : <em>저장된 키 파일 있음</em>}<button type="button" onClick={() => { setName(""); setAgain(true); }}>다시 세팅</button></div>
      {why}
    </div>
  );
  return (
    <div className={styles.field}>
      <div className={`${styles.head} ${look.keyHead}`}><label htmlFor="notify-key"><Caption text="파이어베이스 계정 키 파일" /><b className={look.must}>필수</b>{state}</label><a href={FIREBASE_KEYS} target="_blank" rel="noopener noreferrer" aria-label="키 받는 곳 바로가기 (새 창)">키 받는 곳 바로가기</a>{again && <button type="button" onClick={() => { setName(""); setSaid(undefined); setAgain(false); }}>취소</button>}</div>
      <div className={look.file} data-link={said && !said.ask ? "bad" : name ? undefined : link.state}>
        <span aria-hidden="true"><Sign of="folder" />찾아보기</span>
        {name || file ? <Middle text={name || file} faint={!name} /> : <em data-empty="">{has ? "저장된 키 파일 있음" : "파이어베이스 .json 계정 키 파일 추가"}</em>}
        {!name && file && <small>저장됨</small>}
        <input ref={pick} id="notify-key" data-secret="" type="file" accept=".json,application/json" onChange={(e) => {
          const at = e.currentTarget, file = at.files?.[0];
          setSaid(undefined);
          setName(file?.name ?? "");
          if (file && file.size > BIGGEST) { at.value = ""; setName(""); explain(at, "파이어베이스 계정 키 파일이 아님"); }
        }} />
        <button type="button" className={name ? styles.primary : undefined} {...block(linking ? "진행 중" : !name && "키 파일 선택 필요", linking)} onClick={() => void connect()}><Steady of={["연결", "연결 중"]} now={linking ? "연결 중" : "연결"} /></button>
      </div>
      {said?.ask ? <div className={look.unsure} role="alert"><p>{said.text}</p><b>확인 없이 저장할까요?</b><button type="button" onClick={() => void connect(true)}>저장</button><button type="button" className={styles.quiet} onClick={() => setSaid(undefined)}>취소</button></div>
        : said ? <p className={look.why} data-link="bad" role="alert">{said.text}</p> : !name && why}
    </div>
  );
}

// A name that is too long loses its middle, and keeps how it ends.
function Middle({ text, faint }: { text: string; faint?: boolean }) {
  const at = Math.max(0, text.length - 11);
  return <em dir="ltr" data-keep data-empty={faint || undefined} className={look.middle} title={text}><span>{text.slice(0, at)}</span><span>{text.slice(at)}</span></em>;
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

type Code = { text: string; typed: string; url: string; copied?: boolean; until: number; had: string[] }; // had: the phones that were there before
const markOf = ({ id, at }: NotifyView["phone"]["list"][number]) => `${id} ${at}`;

function Picture({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const grid = qr(text);
    return { size: grid.length + 8, path: grid.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join("") }; // four free ones around it
  }, [text]);
  return <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="연결 QR" shapeRendering="crispEdges"><path d={path} /></svg>;
}

// The phones with the app, and the picture that a new one reads with its camera.
// Left: how a phone is connected. Right: what it may do, and the phones that are.
export function Phones({ view, way }: { view: NotifyView["phone"]; way: PhoneRoad }) {
  const { on, hasKey, ip, web, list } = view, set = { cloud: hasKey, ip: ip.on, own: ip.ownOn, web: web.on }[way];
  const [code, setCode] = useState<Code>();
  const [open, setOpen] = useState(way === "cloud" ? on && set : set); // the picture is there from the start, and its room before it has come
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
  const ready = block(busy ? "진행 중" : !set && NOT_SET[way], busy);
  const good = (one?: Code): one is Code => !!one && !joined && one.until > Date.now();
  // `quiet`: nobody pressed anything.
  async function fresh(button: HTMLElement, { quiet, again }: { quiet?: boolean; again?: boolean } = {}) {
    setBusy(true);
    try {
      const { left, ...rest } = await ask<{ text: string; typed: string; url: string; left: number }>("/api/phones/code", "POST", { again, way });
      if (!button.isConnected) return;
      const at = Date.now(), made = { ...rest, until: at + left, had: list.map(markOf) };
      setNow(at);
      setCode(made);
      return made;
    } catch (e) {
      if (!good(code)) setOpen(false);
      if (!quiet) explain(button, (e as Error).message, 4000, 340);
    } finally { setBusy(false); }
  }
  // One that still holds is shown again. There is never a second one for the same.
  function turn(button: HTMLElement) {
    if (open) return setOpen(false);
    setOpen(true);
    if (good(code)) return setNow(Date.now());
    setCode(undefined);
    void fresh(button);
  }
  async function toApp(button: HTMLElement) {
    const made = good(code) ? code : await fresh(button);
    if (made) openApp(button, made.text);
  }
  const head = useRef<HTMLButtonElement>(null), begun = useRef(false);
  const begin = useEffectEvent(() => { if (open && head.current) void fresh(head.current, { quiet: true }); });
  useEffect(() => {
    if (begun.current) return;
    begun.current = true; // one code for each time the window is opened
    begin();
  }, []);
  async function copyCode(current: Code, button: HTMLElement) {
    const copied = await copy(current.typed);
    setCode(value => value === current ? { ...current, copied } : value);
    if (!copied && button.isConnected) explain(button, "자동 복사 실패");
  }
  const cut = (button: HTMLElement, id: string) => { setBusy(true); ask(`/api/phones/${id}`, "DELETE").catch((e: Error) => explain(button, e.message)).finally(() => setBusy(false)); };
  return (
    <div className={look.both}>
    <section className={look.card} data-open={open} aria-label="폰 연결">
      <h4>
        <button ref={head} type="button" className={look.turn} aria-expanded={open} {...ready} onClick={(e) => turn(e.currentTarget)}><Sign of="link" /><span>폰 연결</span><Arrow open={open} /></button>
        {/Android/i.test(navigator.userAgent) && <button type="button" {...ready} onClick={(e) => void toApp(e.currentTarget)}>이 폰 연결</button>}
      </h4>
      <Fold open={open} lazy><div className={look.code} data-over={(code && !left) || undefined}>
        <div className={look.scan}>
          <span>QR 코드</span>
          <div className={look.qr}>{code && <Picture text={code.text} />}</div>
        </div>
        <div className={look.typed}>
          <span>연결 코드</span>
          <div><code dir="ltr" data-secret="">{left ? code?.typed : ""}</code><button type="button" {...block(!left && "진행 중", !left)} onClick={(e) => code && void copyCode(code, e.currentTarget)}><Sign of="copy" /><Steady of={["복사", "복사됨"]} now={code?.copied ? "복사됨" : "복사"} /></button></div>
        </div>
        <dl>
          <div><dt>{way === "web" ? "도메인" : "PC 주소"}</dt><dd>{code?.url.replace(/^https?:\/\//, "") ?? "\u00a0"}</dd></div>
          <div><dt>남은 시간</dt><dd role="timer">{!code ? "\u00a0" : left ? [...left >= 3600 ? [Math.floor(left / 3600)] : [], Math.floor(left / 60) % 60, left % 60].map((n, i) => (i ? String(n).padStart(2, "0") : n)).join(":") : "0:00"}</dd></div>
          <button type="button" className={code && !left ? styles.primary : undefined} {...block(busy && "진행 중", busy)} onClick={(e) => void fresh(e.currentTarget, { again: true })}>새로 만들기</button>
        </dl>
      </div></Fold>
    </section>
    <section className={look.card} aria-label="폰에서 할 수 있는 것">
      <h4><span><Sign of="phone" />폰에서 할 수 있는 것</span></h4>
      <PhoneCan view={view} />
      <h4 className={look.count}><span>연결된 폰 {list.length > 0 && <b>{list.length}</b>}</span></h4>
      {list.length === 0 && <p className={look.nobody}>연결된 폰 없음</p>}
      {list.length > 0 && <ul key={page} data-paged={pages > 1 || undefined}>{list.slice((page - 1) * PHONES_PER_PAGE, page * PHONES_PER_PAGE).map(({ id, name, at, leaving, pushOnly, mute, ip, web }) => (
        <li key={id}><Sign of="phone" /><div><b title={name}>{name}</b><span data-way={web ? "web" : ip ? "ip" : "cloud"}>{web ? "도메인" : ip ? "IP" : "파이어베이스"}</span></div><time dateTime={at} data-mute={(mute && !leaving) || undefined}>{leaving ? "해제 중" : mute ? "알림 안 됨" : pushOnly ? "알림만" : `${date(Date.parse(at), true)} ${hour(at)}`}</time>{!leaving && <button type="button" className={styles.quiet} aria-label={`${name} 연결 끊기`} {...block(busy && "진행 중", busy)} onClick={(e) => cut(e.currentTarget, id)}>연결 끊기</button>}</li>
      ))}</ul>}
      <PageNumbers snug page={page} pages={pages} onPage={setPage} />
    </section>
    </div>
  );
}
