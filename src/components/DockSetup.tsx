import { useEffect, useId, useRef, useState } from "react";
import type { Versions } from "@/lib/drill-versions";
import { badName, DOCK_OFF, NEWEST, type DockOff, type DockSettings, type DockSetup as Setup, inDocker } from "@/lib/drill-kinds";
import { restoreText } from "@/lib/words";
import { ask } from "./ask";
import styles from "./DockSetup.module.css";
import DockAccess, { openWord } from "./DockAccess";
import { explain, notSaved } from "./explain";
import { bytes } from "./format";
import Fold from "./Fold";
import { Sign } from "./Icon";
import { at, may } from "./me";

const SIZES = [1, 2, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128], CORES = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 64];
const upTo = (all: number[], now: number, most = now) => [...new Set([...all.filter((one) => one <= most), now, most])].sort((a, b) => a - b);
const LATER = 10_000, SLOWLY = 20_000; // ms until it is looked at again while it is open, and while only the addresses are
// Both groups are open until somebody folds them. That stays so in this browser.
const SETUP = "dock-setup-folded", ACCESS = "dock-access-folded";
function useOpen(key: string) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) !== "yes"; } catch { return true; } });
  return [open, () => { setOpen(!open); try { localStorage.setItem(key, open ? "yes" : "no"); } catch { /* until the page closes */ } }] as const;
}
type Typed = "name" | "port";
const offName = (hours: DockOff) => (!hours ? "안 끄기" : hours < 24 ? `${hours}시간 뒤` : `${hours / 24}일 뒤`);

// How the container that a test of this card leaves is switched on, and what the test is done with. Nothing of it is shared with another card. Each is saved as soon as it is changed.
export default function DockSetup({ job, type, home, pc, file, versions, onVersion }: { job: string; type: string; home: string; pc: string; file: string; versions?: boolean; onVersion: () => void }) { // versions: they are for tests that somebody starts
  const id = useId(), [open, turnSetup] = useOpen(SETUP), [told, turnAccess] = useOpen(ACCESS), way = at(home, `/api/drills/${job}/docking?${new URLSearchParams({ dock: pc })}`);
  const [held, setHeld] = useState<{ way: string; its?: DockSettings; why?: string }>(), now = held?.way === way ? held : undefined, its = now?.its;
  const [typed, setTyped] = useState<{ name?: string; port?: string }>({}), [hand, setHand] = useState<{ name?: boolean; port?: boolean }>({}), [before, setBefore] = useState({ name: "", port: "" }), program = inDocker(type); // hand: not by itself; before: what was typed there once
  const asks = open && !!versions && program && its?.version !== undefined, list = at(home, `/api/drills/${job}/versions?${new URLSearchParams(file && { at: file })}`);
  const [known, setKnown] = useState<{ list: string; its: Versions }>(), there = known?.list === list ? known.its : undefined;
  useEffect(() => {
    if (!asks) return;
    let left = false;
    ask<Versions>(list).catch((e: Error): Versions => ({ versions: [], why: restoreText(e.message) })).then((its) => { if (!left) setKnown({ list, its }); });
    return () => { left = true; };
  }, [asks, list]);
  const turn = useRef(0); // an answer from before something was saved counts no more
  useEffect(() => {
    let left = false;
    const look = (first: boolean) => {
      const mine = turn.current, good = () => !left && mine === turn.current;
      ask<DockSettings>(way).then((its) => { if (good()) setHeld({ way, its }); }, (e: Error) => { if (first && good()) setHeld({ way, why: restoreText(e.message) }); });
    };
    look(true);
    const timer = open || told ? setInterval(() => { if (!document.hidden) look(false); }, open ? LATER : SLOWLY) : undefined; // somebody else may have taken the name or the port
    return () => { left = true; clearInterval(timer); };
  }, [way, open, told]);
  const save = (set: Setup, from: HTMLElement) => {
    if (!may("edit")) return explain(from, "권한 없음");
    const was = its!, mine = ++turn.current;
    setHeld({ way, its: { ...was, ...set, port: set.port === undefined ? was.port : set.port || undefined, taken: undefined, held: undefined, ...(set.image === false && { saved: undefined }) } });
    ask<DockSettings>(way, "POST", set).then((its) => { if (mine === turn.current) setHeld({ way, its }); if (set.version !== undefined) onVersion(); }, (e: Error) => { if (mine === turn.current) setHeld({ way, its: was }); notSaved(from, restoreText(e.message)); });
  };
  // A name or a port that somebody types. Left empty it is as if it went by itself.
  const wrong = { name: badName, port: (text: string) => (/^\d+$/.test(text) && Number(text) >= 1024 && Number(text) <= 65535 ? "" : "포트는 1024에서 65535 사이") };
  const put = (what: Typed, text: string, from: HTMLElement) => { if (text !== String(its![what] ?? "")) save(what === "name" ? { name: text } : { port: Number(text) }, from); };
  const done = (what: Typed, from: HTMLInputElement) => {
    const text = typed[what]?.trim(), no = text && wrong[what](text);
    if (text === undefined) return;
    if (no) return notSaved(from, no);
    setTyped({ ...typed, [what]: undefined });
    put(what, text, from);
  };
  const byHand = (what: Typed) => hand[what] ?? !!its?.[what];
  const flip = (what: Typed, auto: boolean, from: HTMLElement) => {
    if (!may("edit")) return explain(from, "권한 없음");
    const last = typed[what]?.trim() || String(its![what] || "");
    setHand({ ...hand, [what]: !auto });
    setTyped({ ...typed, [what]: undefined });
    if (auto) { if (last && !wrong[what](last)) setBefore({ ...before, [what]: last }); put(what, "", from); } else if (before[what]) put(what, before[what], from);
  };
  // The switch never moves. What is used stands beside it, and can be changed once it is off.
  const field = (what: Typed, name: string, by: string, auto: string) => <span className={styles.own}>
    <input type="text" data-what={what} dir="ltr" aria-label={name} readOnly={!byHand(what)} tabIndex={byHand(what) ? undefined : -1} inputMode={what === "port" ? "numeric" : undefined} maxLength={what === "port" ? 5 : 63} spellCheck={false} autoCapitalize="off" autoComplete="off" placeholder={auto}
      value={byHand(what) ? typed[what] ?? String(its![what] || "") : ""} onChange={(e) => setTyped({ ...typed, [what]: e.target.value })} onBlur={(e) => done(what, e.currentTarget)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); done(what, e.currentTarget); } }} />
    <label className={styles.auto}>자동<input type="checkbox" role="switch" aria-label={by} checked={!byHand(what)} onChange={(e) => { const at = e.currentTarget; flip(what, at.checked, at); if (!at.checked && !before[what]) at.closest("span")!.querySelector("input")!.focus(); }} /></label>
  </span>;
  const reach = its && (its.now ?? (its.port || its.next)); // where its program answers, or will
  const older = !!its?.version && its.version !== NEWEST && !!there?.made && !there.versions.includes(its.version) && !there.why; // the backup was made by a newer one meanwhile
  return <>
    <div className={styles.setup}>
      <button type="button" className={styles.fold} aria-expanded={open} aria-controls={id} onClick={turnSetup}>
        <Sign of="settings" /><b>도커 설정</b>
        {its && <span>{program && its.open && <em data-on>다른 PC에서도 접속</em>}<em>{`메모리 ${its.memory}GB`}</em><em>{`CPU ${its.cpus}개`}</em>{!!its.off && <em>{`${offName(its.off)} 꺼짐`}</em>}{its.name && <em><span data-keep>{its.name}</span></em>}{versions && program && its.version && <em>{its.version === NEWEST ? "최신 버전" : `버전 ${its.version}`}</em>}{program && its.port && <em>{`포트 ${its.port}`}</em>}</span>}
        <i><Sign of="down" /></i>
      </button>
      <div id={id}><Fold open={open}>{now?.why ? <p className={styles.none}>{now.why}</p> : !its ? <p className={styles.none}>확인 중</p> : <div className={styles.rows}>
        {asks && <div className={styles.row}>
          <span><b>프로그램 버전</b>{older ? <small data-warn>{`백업의 ${there!.made}보다 새 버전이 아니라 백업과 같은 버전으로 테스트`}</small> : there?.why ? <small data-warn>{there.why}</small> : !there ? <small>확인 중</small> : its.version ? <small>{`백업은 ${there.made}. 정기 테스트는 백업과 같은 버전`}</small> : <small>{there.versions.length ? `백업은 ${there.made}. 더 새 버전으로도 가능` : `백업은 ${there.made}. 더 새 버전 없음`}</small>}</span>
          <span className={styles.own}><select aria-label="프로그램 버전" value={its.version} onChange={(e) => save({ version: e.target.value }, e.currentTarget)}>
            <option value="">백업과 같은 버전</option>
            <option value={NEWEST}>{there?.latest ? `최신 버전 (${there.latest})` : "최신 버전"}</option>
            {[...(its.version && its.version !== NEWEST && !there?.versions.includes(its.version) ? [its.version] : []), ...(there?.versions ?? [])].map((one) => <option key={one} value={one} data-keep>{one}</option>)}
          </select></span>
        </div>}
        {its.name !== undefined && <div className={styles.row}>
          <span><b>컨테이너 이름</b>{its.held ? <small data-warn>다른 컨테이너가 쓰는 이름. 이대로는 남기는 테스트를 할 수 없음</small> : <small>{!byHand("name") ? "자동으로 지음" : typed.name || its.name ? "다음에 남기는 컨테이너부터" : "비어 있어 자동 이름을 씀"}</small>}</span>
          {field("name", "컨테이너 이름", "컨테이너 이름 자동", its.auto ?? "모름")}
        </div>}
        {program && <div className={styles.row}>
          <span><b>접속 포트</b>{its.taken ? <small data-warn>이미 쓰는 포트. 이대로는 켜지지 않음</small> : <small>{!byHand("port") ? its.now ? "지금 쓰는 포트" : "빈 포트를 자동으로 고름" : typed.port || its.port ? "이미 쓰는 포트면 켜지 않음" : "비어 있어 자동으로 고름"}</small>}</span>
          {field("port", "접속 포트", "접속 포트 자동", String(its.now ?? its.next ?? "모름"))}
        </div>}
        {program && <div className={styles.row}>
          <span><b>다른 PC에서도 접속</b>{its.open ? <small data-warn>같은 네트워크의 기기에도 로그인 화면이 보임</small> : <small>같은 집 네트워크에서만. 인터넷에서 온 연결은 거절</small>}</span>
          <input type="checkbox" role="switch" aria-label="다른 PC에서도 접속" checked={its.open} onChange={(e) => save({ open: e.target.checked }, e.currentTarget)} />
        </div>}
        <div className={styles.row}>
          <span><b>메모리 한도</b>{its.most && <small>{`도커에 있는 메모리 ${its.most.memory}GB`}</small>}</span>
          <select aria-label="메모리 한도" value={its.memory} onChange={(e) => save({ memory: Number(e.target.value) }, e.currentTarget)}>{upTo(SIZES, its.memory, its.most?.memory).map((n) => <option key={n} value={n}>{`${n}GB`}</option>)}</select>
        </div>
        <div className={styles.row}>
          <span><b>CPU 한도</b>{its.most && <small>{`도커에 있는 CPU ${its.most.cpus}개`}</small>}</span>
          <select aria-label="CPU 한도" value={its.cpus} onChange={(e) => save({ cpus: Number(e.target.value) }, e.currentTarget)}>{upTo(CORES, its.cpus, its.most?.cpus).map((n) => <option key={n} value={n}>{`${n}개`}</option>)}</select>
        </div>
        <div className={styles.row}>
          <span><b>자동으로 끄기</b><small>켠 때부터. 삭제하지 않음</small></span>
          <select aria-label="자동으로 끄기" value={its.off} onChange={(e) => save({ off: Number(e.target.value) as DockOff }, e.currentTarget)}>{DOCK_OFF.map((n) => <option key={n} value={n}>{offName(n)}</option>)}</select>
        </div>
        {its.image !== undefined && <div className={styles.row}>
          <span><b>도커 이미지 남겨 두기</b><small>{!its.image ? "테스트가 끝나면 삭제" : its.saved ? `남긴 용량 ${bytes(its.saved)}` : "다음 테스트 때 다시 받지 않음"}</small></span>
          <input type="checkbox" role="switch" aria-label="도커 이미지 남겨 두기" checked={its.image} onChange={(e) => save({ image: e.target.checked }, e.currentTarget)} />
        </div>}
      </div>}</Fold></div>
    </div>
    {program && !!its && !!reach && <div className={styles.setup}>
      <button type="button" className={styles.fold} aria-expanded={told} aria-controls={`${id}in`} onClick={turnAccess}>
        <Sign of="open" /><b>접속 방법</b><span><em data-good={its.on || undefined}>{openWord(!!its.on)}</em></span><i><Sign of="down" /></i>
      </button>
      <div id={`${id}in`}><Fold lazy open={told}><DockAccess type={type} port={reach} host={its.host} open={its.open} on={!!its.on} far={!!(home || pc)} blocked={its.blocked} /></Fold></div>
    </div>}
  </>;
}
