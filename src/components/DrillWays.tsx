import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { DockPc } from "@/lib/drill-dock";
import { type DockFacts, dockWhy, type DockLook, type DrillHow, type DrillWay, inDocker } from "@/lib/drill-kinds";
import type { DrillStepId, JobView } from "@/lib/types";
import { language } from "@/i18n";
import { restoreText } from "@/lib/words";
import { ask } from "./ask";
import styles from "./DrillWays.module.css";
import { explain } from "./explain";
import { bytes } from "./format";
import Icon, { Sign } from "./Icon";
import { at } from "./me";
import { OURS } from "@/lib/virtual-id";
import DockBox, { type Boxed } from "./DockBox";
import DockGuide from "./DockGuide";
import DockSetup from "./DockSetup";
import Glide from "./Glide";
import Slip from "./Slip";

// What a way is called, and what it is good for. In Docker only some programs are put up, everything else is just unpacked there.
export const wayName = (type: string, how: DrillHow = "unzip") => (how === "unzip" ? "압축만 풀기" : inDocker(type) ? "도커에 설치하고 직접 복원" : "도커 안에서 풀기");
const wayFor = (type: string, how: DrillHow) => (how === "unzip" ? "파일이 멀쩡한지 확인" : inDocker(type) ? "프로그램이 진짜 켜지는지 확인" : "내 폴더를 쓰지 않고 확인");
const WAYS: DrillHow[] = ["unzip", "docker"];
const READY = "도커 사용 가능", LOOKS = "확인 중";

export const dockOf = (of: { id: string; pc?: string }, pc = "", file = "", more = false, set = false) =>
  ask<DockLook>(at(of.pc, `/api/drills/${of.id}/dock?${new URLSearchParams({ dock: pc, ...(file && { at: file }), ...(more && { more: "yes" }), ...(set && { set: "yes" }) })}`)).catch((e: Error): DockLook => ({ state: "bad", why: restoreText(e.message) }));
export type Docks = { job?: string; home: string; pcs: DockPc[]; file: string; looks: Record<string, DockLook | undefined>; look: (pc: string, still?: boolean) => void }; // still: what is known stays until there is an answer

// How Docker stands on every PC that can be used for a backup. It is asked as soon as that way is chosen, and not before. set: for the tests that are held by themselves.
export function useDocks(of: { id: string; pc?: string } | undefined, on: boolean, file = "", set = false): Docks {
  const [pcs, setPcs] = useState<DockPc[]>([]), [looks, setLooks] = useState<Docks["looks"]>({});
  const round = useRef(0), id = of?.id, home = of?.pc;
  const look = (pc: string, mine = round.current, still = false) => {
    if (!still) setLooks((all) => ({ ...all, [pc]: undefined }));
    void dockOf({ id: id!, pc: home }, pc, file, true, set).then((found) => { if (mine === round.current) setLooks((all) => ({ ...all, [pc]: found })); });
  };
  const begin = useEffectEvent(async (mine: number) => {
    setLooks({});
    const list = await ask<DockPc[]>(at(home, "/api/drills/docks")).catch(() => [{ id: "", name: "이 PC" }]);
    if (mine !== round.current) return;
    setPcs(list);
    for (const one of list) look(one.id, mine);
  });
  useEffect(() => {
    if (!id || !on) return;
    const turns = round;
    void begin(++turns.current);
    return () => { turns.current++; };
  }, [id, home, on, file]);
  return { job: id, home: home ?? "", file, pcs, looks, look: (pc, still) => look(pc, round.current, still) };
}
export const pulled = (look?: DockLook) => (look?.state !== "ok" ? "" : look.pull === 0 ? "없음" : look.pull ? `약 ${bytes(look.pull)}` : "크기 모름");


const n = (many: number) => many.toLocaleString(language);
// What was there once the program ran in Docker.
export const factsOf = ({ repos, users, changes, files }: DockFacts) => [repos !== undefined && `저장소 ${n(repos)}개`, files !== undefined && `파일 ${n(files)}개`, changes !== undefined && `마지막 체인지 ${n(changes)}`, users !== undefined && `사용자 ${n(users)}명`].filter((one) => one !== false);

// Whose Docker is used, and how it stands on each PC. setup: containers can stay there, and how they are switched on can be chosen. versions: and with which version it is tested. what: why it cannot be changed now.
export function DockPcs({ type, docks, pc, what, box, setup, versions, onPick }: { type: string; docks: Docks; pc: string; setup?: boolean; versions?: boolean; what?: string; box?: Boxed; onPick: (pc: string) => void }) {
  const group = useId(), { home, pcs, looks, look } = docks, now = looks[pc];
  const [last, setLast] = useState<Docks["looks"]>({}), keyOf = (id: string) => `${home} ${id}`; // what each was before it is asked again, so that the guide stays until there is an answer
  if (pcs.some(({ id }) => looks[id] && looks[id] !== last[keyOf(id)])) setLast({ ...last, ...Object.fromEntries(Object.entries(looks).flatMap(([id, its]) => (its ? [[keyOf(id), its]] : []))) });
  const [helps, setHelps] = useState(""), helped = pcs.find(({ id }) => keyOf(id) === helps); // the PC whose guide is open
  const gone = pcs.length > 0 && !pcs.some(({ id }) => id === pc); // it was chosen, and is no longer there
  return (
    <div className={styles.way}><div className={styles.dock}>
      <div className={styles.head}>
        <b><Icon type="docker" />도커를 쓸 PC</b>
        <button type="button" onClick={() => { for (const one of pcs) look(one.id); if (gone) look(pc); }}><Sign of="restore" />다시 확인</button>
      </div>
      <div className={styles.pcs} role="radiogroup" aria-label="도커를 쓸 PC" aria-live="polite">
        {[...(pcs.length ? pcs : [{ id: pc, name: "" }]), ...(gone ? [{ id: pc, name: "없는 PC" }] : [])].map(({ id, name }) => {
          const its = gone && id === pc ? { state: "bad" as const, why: "PC 연결에 없음" } : looks[id], { state } = its ?? last[keyOf(id)] ?? {};
          return (
            <label key={id} data-state={its?.state ?? "looks"}>
              <input type="radio" name={`${group}pc`} checked={id === pc} onChange={(e) => { if (what) { explain(e.currentTarget.parentElement!, what); return; } onPick(id); look(id); }} />
              <b data-keep={!!name || undefined}>{name || "\u00a0"}</b>
              <em>{!its ? LOOKS : restoreText(dockWhy(its)) || READY}</em>
              {(state === "none" || state === "off") && <button type="button" aria-haspopup="dialog" onClick={() => setHelps(keyOf(id))}>{state === "off" ? "켜는 방법" : "설치 방법"}</button>}
            </label>
          );
        })}
      </div>
      {now?.state === "ok" && <dl className={styles.about}>
        {now.engine && <div><dt>도커 버전</dt><dd data-keep>{now.engine}</dd></div>}
        {now.version && <div><dt>프로그램 버전</dt><dd><span data-keep>{now.version}</span>{now.made && <em>{`백업은 ${now.made}`}</em>}</dd></div>}
        {now.image && <div><dt>이미지</dt><dd><span data-keep>{now.image}</span>{now.there && <em>이미 있음</em>}</dd></div>}
        {now.version && !(now.there && now.pull === 0) && <div><dt>내려받기</dt><dd>{pulled(now)}</dd></div>}
        {now.used !== undefined && <div><dt>도커가 쓰는 공간</dt><dd data-keep>{bytes(now.used)}</dd></div>}
        {inDocker(type) && now.room !== undefined && <div><dt>필요한 용량</dt><dd>{`약 ${bytes(now.room)}`}</dd></div>}
        {!box?.on && <div><dt>도커의 남은 공간</dt><dd>{now.free === undefined ? "모름" : bytes(now.free)}</dd></div>}
      </dl>}
      {setup && docks.job && now?.state === "ok" && <DockSetup key={pc} job={docks.job} type={type} home={home} pc={pc} file={docks.file} versions={versions} onVersion={() => look(pc, true)} />}
      {box && <DockBox {...box} />}
      {helped && <DockGuide pc={helped} its={looks[helped.id]} last={last[helps]} onLook={() => look(helped.id)} onClose={() => setHelps("")} />}
    </div></div>
  );
}

// Why a card cannot be tried out in Docker. Both ways are always shown, so that nobody looks for the missing one.
export const notDocked = ({ id, method, drillDocker }: Pick<JobView, "id" | "method" | "drillDocker">) => (drillDocker ? "" : id.startsWith(OURS) ? "가상 PC는 도커를 쓸 수 없음" : method === "sync" ? "동기화 백업은 복원 테스트 없음" : "그 PC의 프로그램 버전업 필요");

// What a way looks like, with the reason in place of what it does when it cannot be.
const Face = ({ type, how, no }: { type: string; how: DrillHow; no?: string }) => <>
  <i>{how === "docker" ? <Icon type="docker" /> : <Sign of="open" />}</i>
  <span><b>{wayName(type, how)}</b>{no ? <em>{no}</em> : <small>{wayFor(type, how)}</small>}</span>
</>;

const End = ({ name, on, turn }: { name: string; on: boolean; turn: (on: boolean, from: HTMLElement) => void }) => <label><input type="checkbox" role="switch" checked={on} onChange={(e) => turn(e.target.checked, e.currentTarget.parentElement!)} /><b>{name}</b></label>;
// What is not deleted at the end, by the steps of the test.
export const staysOf = ({ how, keep, folder }: DrillWay): DrillStepId[] => [...((how === "docker" ? folder : keep) ? ["clear" as const] : []), ...(how === "docker" && keep ? ["drop" as const] : [])];

// The two ways to try a backup out, and for the one in Docker, whose. what: why nothing can be changed now. no: why it cannot be done in Docker. keeps: what was unpacked may stay, which an older version does not know. folders: also the folder of one in Docker. live: and may stay switched on, which is not offered for set tests.
export default function DrillWays({ type, way, docks, keeps, folders, live, what, no, box, onPick }: { type: string; way: DrillWay; docks: Docks; keeps: boolean; folders: boolean; live?: boolean; what?: string; no?: string; box?: Boxed; onPick: (way: DrillWay) => void }) {
  const group = useId(), pc = way.pc ?? "", docked = way.how === "docker", program = inDocker(type);
  const [other, setOther] = useState<Pick<DrillWay, "keep" | "folder" | "on">>({}); // what was chosen for the container, while there is none; nothing yet: see startWay
  const folder = docked ? !!way.folder : !!way.keep;
  // Another way: the folder stays or goes as before, and so does the container.
  const turned = (how: DrillHow): DrillWay => {
    if (how === way.how) return way;
    if (docked) { setOther({ keep: way.keep, on: way.on }); return { how, keep: program ? folder : !!other.folder }; }
    setOther({ ...other, folder });
    const keep = other.keep ?? !!live;
    return { how, ...(pc && { pc }), keep, ...(program && { folder }), ...(keep && (other.on ?? (live && program)) && { on: true }) };
  };
  const pick = (next: DrillWay, from: HTMLElement) => (what ? explain(from, what) : onPick(next));
  return (
    <div className={styles.way}>
      <div className={styles.two} role="radiogroup" aria-label="테스트 방식">
        {WAYS.map((how) => { const not = how === "docker" ? no : ""; return (
          <label key={how} data-how={how} data-no={!!not || undefined}>
            <input type="radio" name={`${group}how`} checked={way.how === how} aria-disabled={!!not || undefined} onChange={(e) => not ? explain(e.currentTarget.parentElement!, not) : pick(turned(how), e.currentTarget.parentElement!)} />
            <Face type={type} how={how} no={not} />
          </label>
        ); })}
      </div>
      <Glide>{way.how === "docker" && <DockPcs type={type} setup={keeps} versions={live} docks={docks} pc={way.pc ?? ""} what={what} box={box} onPick={(pc) => onPick({ ...way, pc: pc || undefined })} />}</Glide>
      {keeps && <Glide><div className={styles.ends}>
        <Slip on={!!way.keep || (docked && !!way.folder)}><small>카드마다 마지막 것 하나만 남김</small></Slip>
        <Slip on={!docked || (program && folders)}><End name="테스트 폴더 삭제" on={!folder} turn={(on, from) => pick(docked ? { ...way, folder: !on } : { ...way, keep: !on }, from)} /></Slip>
        {live && <Slip on={docked && !!way.keep}><End name="켜진 채로 유지" on={!!way.on} turn={(on, from) => pick({ ...way, on }, from)} /></Slip>}
        <Slip on={docked}><End name="도커 삭제" on={!way.keep} turn={(on, from) => pick({ ...way, keep: !on, ...(on && { on: false }) }, from)} /></Slip>
      </div></Glide>}
    </div>
  );
}
