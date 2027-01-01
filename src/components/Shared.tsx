import { tr } from "@/i18n";
import { explain, missing, buttonState } from "./explain";
import { createContext, useContext, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { folderFor, storeSub, tailParts } from "@/lib/places";
import type { Drive, In, Job, JobView, Store } from "@/lib/types";
import { nextCheck, StoreChecks, storeLabel } from "./Checkup";
import Steady from "./Steady";
import { type Answer, check } from "./check";
import { inUse } from "./folds";
import { useOpeningCheck } from "./opening-check";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { join, kindOf, offered, StorePcs, useDepots } from "./depots";
import { Sign } from "./Icon";
import { Keep } from "./keep";
import { at, may } from "./me";
import { Road } from "./Lies";
import { cut, filledOf, inDepot, pathOf, pathOfWay, wayIn, wholeOf } from "./folder-names";
import Mark from "./Mark";
import Meter from "./Meter";
import CloudAccount from "./CloudAccount";
import { storeAccount, tellsAccount, useAccounts } from "./accounts";
import part from "./Part.module.css";
import { resize } from "./resize";
import look from "./StoreTab.module.css";

const WAYS = [[false, "개별 저장소"], [true, "공용 저장소"]] as const;

// Whether a place belongs to this backup alone or is taken from the stores that all backups can use. It stands in the title line of the place. What was typed or chosen for the other one stays.
export function Whose({ share, name, onShare }: { share: boolean; name: string; onShare: (share: boolean) => void }) {
  return (
    <div className={part.whose} role="radiogroup" aria-label="개별 또는 공용">
      {WAYS.map(([is, word]) => <label key={word}><input type="radio" checked={share === is} onChange={(e) => swap(e.currentTarget, () => onShare(is))} />{word}</label>)}
      <input type="hidden" name={name} value={share ? "yes" : "no"} />
    </div>
  );
}
// Both halves are there all the time, and one of them is seen. The box grows or shrinks to what the other one needs.
export const Either = ({ share, own, shared }: { share: boolean; own: React.ReactNode; shared: React.ReactNode }) => <><i hidden data-held /><div><div className={styles.fields} hidden={share}>{own}</div><div className={styles.fields} hidden={!share}>{shared}</div></div></>;
export function swap(at: Element, change: () => void) {
  const part = at.closest<HTMLElement>("section"), held = part?.querySelector<HTMLElement>("[data-held]");
  if (held && !part!.hasAttribute("data-shut")) resize(held, change);
  else change();
}

export const FolderError = createContext<{ id: string; why: string } | undefined>(undefined);

export function useEndFolder(job: Job, id: string, saved?: In) {
  const original = saved?.id === id && saved.sub ? saved : undefined;
  const [edit, set] = useState<{ id: string; manual: boolean; text: string; matched?: string }>();
  const value = edit?.id === id ? edit : { id, manual: !!original?.manual, text: original?.sub ?? "" };
  const depot = useDepots((job as JobView).pc).find((d) => d.id === id);
  const home = useContext(StorePcs).find((p) => p.id === ((job as JobView).pc ?? ""))?.name;
  const base = folderFor(depot?.copy && depot.drive && home ? { id: job.id, name: `${job.name} (${home})` } : job); // copies in a cloud lie there with the name of the PC
  let sub = value.manual ? tailParts(value.text).join("/") : original && !original.manual ? original.sub : base;
  if (depot && !value.manual && (!original || original.manual)) {
    const taken = new Set(depot.uses.filter((u) => u.job !== job.id && u.sub).map((u) => u.sub!.split("/")[0].toLowerCase()));
    for (let n = 2; n < 100 && taken.has(sub.toLowerCase()); n++) sub = base + " " + n;
  }
  if (!value.manual && value.matched) sub = value.matched;
  return { ...value, sub, original, set: (patch: Partial<typeof value>) => set({ ...value, ...patch }) };
}

// The name of the folder of the card in a store: by itself, or typed. name: what the fields of it are called. onMatch: gives it the name that the card has now.
export function EndFolder({ id, field, name, tail, mode, onMatch }: { id: string; field: string; name: string; tail: ReturnType<typeof useEndFolder>; mode?: React.Ref<HTMLSelectElement>; onMatch?: (button: HTMLButtonElement) => void }) {
  const error = useContext(FolderError);
  return (
    <div className={look.end} data-end={id}>
      <div className={styles.head}>
        <label htmlFor={field + "-mode"}>끝 폴더</label>
      </div>
      <select id={field + "-mode"} ref={mode} name={name + "Mode"} value={tail.manual ? "manual" : "auto"} onChange={(e) => tail.set({ manual: e.target.value === "manual" })}>
        <option value="auto">자동</option><option value="manual">직접 입력</option>
      </select>
      {!tail.manual && tail.matched && <input type="hidden" name={name + "Match"} value="yes" />}
      <input type="hidden" name={name + "Was"} value={tail.original?.sub ?? ""} />
      <span className={look.match}>
        <input aria-label="끝 폴더" name={name} readOnly={!tail.manual} value={tail.manual ? tail.text : tail.sub} onChange={(e) => tail.set({ text: e.target.value })} />
        {!tail.manual && onMatch && <button type="button" aria-label="이름 다시 맞추기" onClick={(e) => onMatch(e.currentTarget)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 10a8 8 0 1 0 0 4M20 4v6h-6" />
          </svg>
        </button>}
      </span>
      {error?.id === id && <span role="alert" className={styles.failed}>{error.why}</span>}
    </div>
  );
}

// Which of them. `copy`: for copies made by hand. `now`: where it lies there already.
export function Choice({ job, id, name, place, copy = false, now, onPick, tail, problem }: { problem?: string; place: string; tail: ReturnType<typeof useEndFolder>; job: Job; id: string; name: string; copy?: boolean; now?: { dest: string; drive?: Drive }; onPick: (id: string) => void }) {
  const { pc } = job as JobView, all = useDepots(pc), depots = offered(all, copy), depot = depots.find((d) => d.id === id);
  const select = useRef<HTMLSelectElement>(null);
  const field = useId(), checks = useContext(StoreChecks);
  const saved = !copy && !!now && tail.original?.sub === tail.sub;
  const slot = JSON.stringify([id, tail.sub]);
  const [local, setLocal] = useState<{ slot: string; answer?: Answer; order: number }>();
  const last = saved ? checks?.checked?.stores?.[place] : undefined;
  const here = local?.slot === slot ? local : undefined;
  const busy = !!here && !here.answer;
  const result = last && last.depot === id && last.sub === tail.sub && last.order >= (here?.order ?? 0) ? last : here?.answer;
  const failed = !busy && result?.good === false;
  const message = busy ? "확인 중" : result?.temporary ? tr("연결 확인 불가") + ": " + tr(result.text.endsWith(". 인터넷 문제") ? "인터넷 문제" : result.text) : result?.text;
  const soft = !!depot && !depot.drive; // what is wrong with a folder keeps nothing from being saved
  const tone = failed ? result.temporary ? styles.below : (soft ? styles.mild : styles.failed) + " " + styles.below : busy ? "" : styles.ok;
  async function test(preview: boolean) {
    if (busy || !depot) return;
    const order = nextCheck();
    setLocal({ slot, order });
    const drive = depot.drive, use = drive?.s3 ? "s3" : drive ? "drive" : "save";
    const answer = await check({ preview, job: job.id, place, depot: id, sub: tail.sub, room: true, use, value: now?.drive?.folder ?? now?.dest ?? "" });
    setLocal((current) => current?.order === order ? { slot, answer, order } : current);
    if (!select.current || select.current.value !== id) return;
    if (saved && checks) checks.tell(place, { ...answer, order, depot: id, sub: tail.sub, label: storeLabel(checks.job, place), drive: use === "drive" });
  }
  useOpeningCheck(select, () => { if (now && depot && depot.lacks !== "설정 필요") void test(true); });
  // If a later background quota reading contradicts the last check, verify the folder too.
  const known = depot?.room?.known;
  const verify = useEffectEvent(() => {
    if (!depot?.drive || !now || !select.current || !inUse(select.current) || !result) return;
    if (known ? result.temporary : known === false && result.room?.known) void test(true);
  });
  useEffect(() => {
    const timer = setTimeout(() => verify());
    return () => clearTimeout(timer);
  }, [known]);
  const mailAt = useAccounts([pc ?? ""]);
  const why = (d: (typeof depots)[number]) => d.lacks || (copy && d.drive && !d.forCards && d.id !== tail.original?.id ? "이 PC의 프로그램 버전업 필요" : "");
  // By the names of the folders, where only an address is known otherwise.
  const key = copy ? "storeTail" : "tail";
  const mode = useRef<HTMLSelectElement>(null);
  const matching = useRef(false);
  async function match(button: HTMLButtonElement) {
    if (matching.current) return;
    matching.current = true;
    try {
      const { sub } = await ask<{ sub?: string }>("/api/check", "POST", { job: job.id, place, depot: id, matchTail: true }, pc);
      if (!button.isConnected || select.current?.value !== id || mode.current?.value !== "auto") return;
      if (!sub) return explain(button, "이 PC의 프로그램 버전업 필요");
      if (sub === tail.sub) return explain(button, "이미 맞는 이름");
      mode.current.dispatchEvent(new Event("change", { bubbles: true }));
      tail.set({ matched: sub });
    } catch (e) {
      if (button.isConnected && select.current?.value === id && mode.current?.value === "auto") explain(button, (e as Error).message);
    } finally { matching.current = false; }
  }
  const unchanged = now && !(copy && depot?.drive) && tail.sub === tail.original?.sub;
  const google = !!depot?.drive && !depot.drive.s3;
  const way = depot && ((unchanged ? now.drive?.way : undefined) ?? wayIn(depot, job, tail.sub));
  const folder = google
    ? (way ? pathOfWay(way) : cut(tail.sub))
    : unchanged ? pathOf(filledOf(now)) : depot && pathOf(inDepot(depot, job, tail.sub));
  const at = (d: (typeof depots)[number]) => pathOf(filledOf(d), d.drive?.way);
  const selected = depot && at(depot);
  const option = (d: (typeof depots)[number]) => {
    const path = at(d);
    return [d.title, tr(kindOf(d)), tellsAccount(d.drive) && tr(mailAt(pc ?? "", storeAccount(d.id))), path && wholeOf(path), tr(why(d))].filter(Boolean).join("\u2002");
  };
  // The same with its picture, where the browser can show one in a list: the others show the words alone.
  const picture = (d: (typeof depots)[number]) => {
    const path = at(d), reason = why(d);
    return <><Mark drive={d.drive} size={20} /><b data-keep>{d.title + "\u2002"}</b><span data-keep>{[tr(kindOf(d)), tellsAccount(d.drive) && tr(mailAt(pc ?? "", storeAccount(d.id))), path && wholeOf(path)].filter(Boolean).join("\u2002")}</span>{reason && <em>{"\u2002" + tr(reason)}</em>}</>;
  };
  return (
    <>
      <div className={depot ? look.endRow : undefined}>
        <div className={styles.field + " " + look.checked}>
          <div className={styles.head}>
            <label htmlFor={field}>공용 저장소</label>
            <button type="button" data-test {...buttonState(busy ? "확인 중" : !depot && "저장소 선택 필요", "busy")} aria-label="공용 저장소 테스트" className={failed && !result.temporary ? soft ? styles.unsure : styles.bad : undefined} onClick={() => void test(false)}><Steady of={["테스트", "✓ 테스트"]} now={!busy && result?.good ? "✓ 테스트" : "테스트"} /></button>
            {problem ? <p role="alert" title={problem} className={`${look.report} ${styles.failed} ${styles.below}`}>{problem}</p> : <p role="status" title={message} className={look.report + " " + tone}>{message}</p>}
          </div>
          <span className={look.choice} data-pictures={copy || undefined}>
            <select id={field} ref={select} aria-invalid={!!problem || undefined} title={depot && option(depot)} name={name} value={depot ? id : ""} onChange={(e) => { const next = depots.find((d) => d.id === e.target.value), reason = next && why(next); if (reason) explain(e.currentTarget, reason); else onPick(e.target.value); }}>
              <option value="">{depots.length ? "저장소 선택" : "등록된 공용 저장소 없음"}</option>
              {depots.map((d) => <option key={d.id} value={d.id} data-no={!!why(d) || undefined}>{copy ? picture(d) : option(d)}</option>)}
            </select>
            {depot && depot.lacks !== "설정 필요" && selected && <span aria-hidden="true">{copy && <Mark drive={depot.drive} size={18} />}<b>{depot.title} {tr(kindOf(depot))}</b><Road path={selected} /></span>}
          </span>
        </div>
        {depot && <EndFolder id={id} field={field} name={key} tail={tail} mode={mode} onMatch={(button) => void match(button)} />}
      </div>
      <div className={look.goes}>
        <p><span>{copy ? "실제 복사 폴더" : "실제 저장 폴더"}<CloudAccount className={styles.beside} pc={pc} drive={depot?.drive} of={storeAccount(depot?.id)} /></span><b data-keep title={folder && wholeOf(folder)}>{folder ? <Road path={folder} /> : depot ? "\u00a0" : <i>저장소 선택 필요</i>}</b></p>
        <Meter never={!depot} room={busy || result?.good === false ? undefined : result?.room ?? depot?.room} />
      </div>
    </>
  );
}

// Makes a store for all out of a place of this backup, in the list for places or in the one for copies. Nothing moves. `called`: what the place is called now, to start with; there: a store that was there for this folder already.
export function Give({ job, called, what, onDone }: { job: Job; called: string; what: { place: string } | { store: string; empty?: boolean }; onDone: (id: string, there?: string) => void }) {
  const keep = useContext(Keep);
  const input = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [name, setName] = useState<string | null>(null); // while it is asked for
  const [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  if (!may("admin")) return null;
  async function go() {
    if (busy) return;
    if (!name?.trim()) return missing(input.current);
    setBusy(true);
    setSaid("");
    try {
      await keep();
      const { id, there } = await ask<{ id: string; there?: string }>(at((job as JobView).pc, "/api/depots"), "POST", { from: job.id, ...what, name: name!.trim() });
      swap(frame.current!, () => onDone(id, there));
      setName(null);
    } catch (e) {
      setSaid((e as Error).message);
    }
    setBusy(false);
  }
  const copy = "store" in what;
  return (
    <div className={look.give} ref={frame}>
      <button type="button" {...buttonState(busy && "등록 중", "busy")} aria-expanded={name !== null} onClick={() => { setSaid(""); setName(name === null ? called : null); }}><Sign of="add" />{copy ? "공용 영구 저장소로 등록" : "공용 백업 저장소로 등록"}</button>
      {name !== null && <Bubble frame={frame} onClose={() => { if (!busy) setName(null); }}><div className={`${styles.sure} ${look.naming}`}>
        <b>{copy ? "공용 영구 저장소로 등록" : "공용 백업 저장소로 등록"}</b>
        <label>저장소 이름<input ref={input} autoFocus value={name} maxLength={40} disabled={busy} onFocus={(e) => e.target.select()} onChange={(e) => { setSaid(""); setName(e.target.value); }} onKeyDown={(e) => { if (e.key !== "Enter" || e.nativeEvent.isComposing) return; e.preventDefault(); void go(); }} /></label>
        <p className={styles.failed} role="status">{said || "\u00a0"}</p>
        <div><button type="button" {...buttonState(busy && "등록 중", "busy")} onClick={() => setName(null)}>취소</button><button type="button" className={styles.primary} {...buttonState(busy && "등록 중", "busy")} onClick={() => void go()}>등록</button></div>
      </div></Bubble>}
    </div>
  );
}
// The folder was among the stores already, so no second one was made.
export const Joined = ({ there }: { there: string }) => there && <p className={styles.ok} role="status">{`이미 등록된 저장소 "${there}"에 연결`}</p>;

export const storeFolder = (job: JobView, store: Store) => store.dest && join(store.dest, storeSub(job, store), job.pc);
