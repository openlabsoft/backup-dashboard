import { type KeyboardEvent, useEffect, useState } from "react";
import { tr } from "@/i18n";
import { isHome, type PhoneRoad } from "@/lib/phone-way";
import type { DomainLink, NotifyView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import { block, explain, notSaved } from "./explain";
import { Sign } from "./Icon";
import { useKept } from "./PhoneCan";
import look from "./PhoneWays.module.css";
import Steady from "./Steady";

type View = NotifyView["phone"];
const WAYS = [
  { of: "cloud", sign: "cloud", name: "파이어베이스", note: "밖에서도 됨, 키 파일 필요" },
  { of: "ip", sign: "wifi", name: "내부 IP", note: "같은 와이파이에서만, 준비 없음" },
  { of: "own", sign: "link", name: "커스텀 IP", note: "밖에서도 됨, 공유기 설정 필요" },
  { of: "web", sign: "globe", name: "도메인", note: "밖에서도 됨, 도메인 필요" },
] as const;

// How the next phone is connected. Those that are connected already stay, each with the way it has.
export function PhoneWays({ way, onWay }: { way: PhoneRoad; onWay: (way: PhoneRoad) => void }) {
  return (
    <div className={look.ways} role="radiogroup" aria-label="연결 방식">
      {WAYS.map(({ of, sign, name, note }) => (
        <label key={of} data-on={way === of || undefined}>
          <input type="radio" name="phone-way" checked={way === of} onChange={() => onWay(of)} />
          <i aria-hidden="true"><Sign of={sign} /></i>
          <b>{name}</b>
          <small>{tr(note).split(", ").map((one) => <span key={one}>{one}</span>)}</small>
        </label>
      ))}
    </div>
  );
}

const KIND = { wire: "유선", air: "와이파이" };
const put = (what: object) => ask("/api/notify/phone", "PUT", what);
const bare = (url: string) => url.replace(/^https?:\/\//, ""), portOf = (at = "") => /:(\d+)$/.exec(at)?.[1] ?? "";
const hostOf = (at: string) => at.replace(/:\d+$/, "");
const onEnter = (done: (at: HTMLInputElement) => void) => (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); done(e.currentTarget); } };

// Where phones from outside arrive: nothing else of the dashboard is there.
function Port({ port }: { port: number }) {
  const { value, set, said } = useKept(port, (next) => put({ port: next })), [typed, setTyped] = useState<string>();
  const done = (at: HTMLInputElement) => {
    if (typed === undefined) return;
    setTyped(undefined);
    if (!at.validity.valid || !typed) notSaved(at, "포트는 1에서 65535 사이");
    else if (Number(typed) !== value) void set(Number(typed), at);
  };
  return <><input type="number" className={look.port} aria-label="폰 전용 포트" min={1} max={65535} required value={typed ?? value} onChange={(e) => setTyped(e.target.value)} onBlur={(e) => done(e.currentTarget)} onKeyDown={onEnter(done)} />{said}</>;
}
const Taken = () => <em className={look.bad}>포트 사용 중, 다른 번호 필요</em>;

function Firewall({ port }: { port: number }) {
  const [is, setIs] = useState<{ port: number; open: boolean | null }>(), [busy, setBusy] = useState(false);
  useEffect(() => {
    let left = false;
    ask<{ open: boolean | null }>("/api/notify/phone/firewall").then(({ open }) => { if (!left) setIs({ port, open }); }, () => { /* not known then */ });
    return () => { left = true; };
  }, [port]);
  if (is?.port !== port || is.open !== false) return null;
  const open = (at: HTMLElement) => { setBusy(true); ask("/api/notify/phone/firewall", "POST").then(() => setIs({ port, open: true }), (e: Error) => explain(at, e.message, 5000, 340)).finally(() => setBusy(false)); };
  return <button type="button" {...block(busy && "윈도우 허용 창 확인 필요", busy)} onClick={(e) => open(e.currentTarget)}>방화벽 열기</button>;
}

const Turn = ({ on, name }: { on: ReturnType<typeof useKept<boolean>>; name: string }) => (
  <label className={`${styles.toggle} ${look.on}`} data-on={on.value || undefined}>{on.value ? "켜짐" : "꺼짐"}<input type="checkbox" role="switch" aria-label={name} checked={on.value} onChange={(e) => void on.set(e.target.checked, e.currentTarget)} /></label>
);

// By the address of this PC at home: found by itself, and chosen where there are several.
export function PhoneAddress({ view: { ip } }: { view: View }) {
  const on = useKept(ip.on, (next) => put({ ip: next })), url = useKept(ip.url, (next) => put({ url: next })), { addresses } = ip;
  return (
    <div className={look.box}>
      <div className={look.line}>
        <div className={look.address}>
          <b>PC 주소</b>
          {addresses.length > 1 ? <select aria-label="PC 주소" value={addresses.some((one) => one.url === url.value) ? url.value : ""} onChange={(e) => void url.set(e.target.value, e.currentTarget)}>
            <option value="">자동</option>
            {addresses.map((one) => <option key={one.url} value={one.url}>{`${bare(one.url)} (${KIND[one.kind]})`}</option>)}
          </select> : <span className={look.own} dir="ltr">{bare(addresses[0]?.url ?? "")}</span>}
          {url.said}
        </div>
        <Turn on={on} name="내부 IP 연결" />
      </div>
    </div>
  );
}

const IP = /^((25[0-5]|2[0-4]\d|1?\d?\d)(\.(?!$)|$)){4}$/;
// By an address that somebody writes down. With one outside the port for phones alone opens by itself, and the router has to lead to it: from any port of its own.
export function PhoneOwn({ view: { ip, port, door } }: { view: View }) {
  const on = useKept(ip.ownOn, (next) => put({ ownOn: next })), [typed, setTyped] = useState<{ ip: string; at?: string }>(), [busy, setBusy] = useState(false), [change, setChange] = useState(false);
  const screen = portOf(ip.addresses[0]?.url), now = typed ?? { ip: hostOf(ip.own), at: portOf(ip.own) || undefined }, at = now.at ?? (isHome(now.ip) && screen || String(port)), same = !!ip.own && `${now.ip.trim()}:${at}` === ip.own, taken = door === "taken";
  async function link(field: HTMLElement) {
    if (!IP.test(now.ip.trim()) || !(Number(at) > 0 && Number(at) < 65536)) return notSaved(field, now.ip.trim() ? "IP 주소나 포트가 올바르지 않음" : "IP 주소 필요"); // what was typed stays
    setBusy(true);
    try { await put({ own: `${now.ip.trim()}:${Number(at)}` }); setTyped(undefined); } catch (e) { notSaved(field, (e as Error).message); }
    setBusy(false);
  }
  const enter = onEnter((field) => { if (!same && !busy) void link(field); });
  return (
    <div className={look.box}>
      <div className={look.line}>
        <div className={look.address}>
          <b>PC 주소</b>
          <span className={look.own} dir="ltr">
            <input aria-label="IP 주소" inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="203.0.113.5" value={now.ip} onChange={(e) => setTyped({ ip: e.target.value, at: now.at })} onKeyDown={enter} />
            <b>:</b>
            <input aria-label="포트" inputMode="numeric" autoComplete="off" value={at} onChange={(e) => setTyped({ ip: now.ip, at: e.target.value.replace(/\D/g, "").slice(0, 5) })} onKeyDown={enter} />
          </span>
        </div>
        {same ? <Turn on={on} name="커스텀 IP 연결" /> : <button type="button" className={styles.primary} {...block(busy && "확인 중", busy)} onClick={(e) => void link(e.currentTarget)}>연결</button>}
      </div>
      {same && on.value && ip.out && <div className={look.line}>
        <div className={look.address}>
          <b>공유기</b>
          <span className={look.route}><i>{`${portOf(ip.own)} 포트를 이 PC의 ${port} 포트로 연결`}</i>{screen && <small>{`${screen} 포트는 열지 마세요`}</small>}</span>
          {(change || taken) && <><span>PC 포트</span><Port port={port} /></>}
          {taken && <Taken />}
        </div>
        <Firewall port={port} />
        {!change && !taken && <button type="button" className={styles.quiet} onClick={() => setChange(true)}>PC 포트 변경</button>}
      </div>}
    </div>
  );
}

// The https address of a tunnel or a proxy that leads to this PC.
export function PhoneDomain({ view: { web, port, door } }: { view: View }) {
  const on = useKept(web.on, (next) => put({ web: next })), [typed, setTyped] = useState<string>(), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; ask?: boolean }>(), [how, setHow] = useState(false), shown = how || door === "taken", [copied, setCopied] = useState(false);
  const value = typed ?? web.url, same = !!web.url && value.trim() === web.url, here = `http://localhost:${port}`;
  async function link(at: HTMLElement, sure = false) {
    if (!value.trim()) return notSaved(at, "도메인 필요");
    setBusy(true);
    setSaid(undefined);
    try {
      const { state, why = "" } = await ask<DomainLink>("/api/notify/phone/domain", "POST", { url: value.trim(), sure });
      if (state === "ok") setTyped(undefined); else setSaid({ text: why, ask: true });
    } catch (e) { setSaid({ text: (e as Error).message }); }
    setBusy(false);
  }
  return (
    <div className={look.box}>
      <div className={look.line}>
        <label className={`${look.address} ${look.name}`}>
          <b>도메인</b>
          <input type="url" dir="ltr" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://backup.example.com" value={value} onChange={(e) => { setTyped(e.target.value); setSaid(undefined); }} onKeyDown={onEnter((at) => { if (!same && !busy) void link(at); })} />
        </label>
        <button type="button" className={styles.quiet} aria-expanded={shown} onClick={() => setHow(!how)}><Sign of="help" />준비 방법</button>
        {same && !said ? <Turn on={on} name="도메인 연결" />
          : <button type="button" className={styles.primary} {...block(busy && "확인 중", busy)} onClick={(e) => void link(e.currentTarget, said?.ask)}>{busy ? "확인 중" : said?.ask ? "그래도 연결" : "연결"}</button>}
        {said && <p className={look.bad} role="alert">{said.text}</p>}
      </div>
      {shown && <ol className={look.steps}>
        <li>Cloudflare Tunnel이나 역방향 프록시에서 도메인을 이 주소로 연결
          <div className={look.address}>
            <span className={look.own} dir="ltr">http://localhost:<Port port={port} /></span>
            <button type="button" className={styles.quiet} onClick={(e) => { const at = e.currentTarget; void copy(here).then((ok) => { setCopied(ok); if (!ok) explain(at, "자동 복사 실패"); }); }}><Sign of="copy" /><Steady of={["복사", "복사됨"]} now={copied ? "복사됨" : "복사"} /></button>
            {door === "taken" && <Taken />}
          </div>
        </li>
        <li>https 인증서 켜기 (Cloudflare Tunnel은 자동으로 켜짐)</li>
        <li>도메인을 적고 연결 누르기</li>
      </ol>}
    </div>
  );
}