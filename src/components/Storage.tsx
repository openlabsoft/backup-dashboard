import { OURS } from "@/lib/virtual-id";
import { block, explain } from "./explain";
import { useContext, useRef, useState } from "react";
import Steady from "./Steady";
import { ASIDE, FIRST_PLACE, placesOf } from "@/lib/places";
import { flushSync } from "react-dom";
import { MOST, START } from "@/lib/limits";
import { CLOUDS, onlyFiles } from "@/lib/steps";
import type { Drive, Job, JobView, S3 } from "@/lib/types";
import styles from "./Backups.module.css";
import Bucket from "./Bucket";
import CheckField from "./CheckField";
import { useComing } from "./coming";
import { useDepots } from "./depots";
import Dim from "./Dim";
import { unfold, useFold } from "./folds";
import GoogleDrive, { Connect } from "./GoogleDrive";
import { Sign } from "./Icon";
import Lock from "./Lock";
import Locked from "./Locked";
import { ask } from "./ask";
import { Live } from "./keep";
import Label from "./Label";
import { may, most } from "./me";
import { BUCKETS, GOOGLE } from "./places";
import Lies from "./Lies";
import CloudAccount from "./CloudAccount";
import { placeAccount, storeAccount } from "./accounts";
import { EMPTY, filledIn, filledOf, inDepot, useWay, wayIn } from "./folder-names";
import { arrive, New } from "./New";
import part from "./Part.module.css";
import Part, { Numbered, Row, Rows } from "./Part";
import { resize } from "./resize";
import { Choice, Either, Give, Joined, swap, useEndFolder } from "./Shared";
import SignAt from "./SignAt";
import { storeOf } from "./stores";
import { HowTo } from "./WebLink";

// What is asked of one place.
type One = { job: Job; place?: string; lender?: Drive; method: string; connection?: Drive["connection"]; copy?: boolean; folderField?: React.ReactNode; onStore: (store: string) => void }; // root: of a store that each backup gets a folder in; copy: for copies

// Where the backup goes: a folder, or a cloud. The unused half stays in the page, hidden, so switching does not lose what was typed. `job`: as if it went only here.
export function PlaceFields({ job, place, lender, method, connection: known, copy, folderField, onStore }: One) {
  const s3 = job.drive?.s3;
  const saved = s3 ? undefined : job.drive;
  const lent = !saved?.hasSecret && !lender?.s3 && lender; // another card has them already
  const [storage, setStorage] = useState<string>(storeOf(job));
  const [chosen, setChosen] = useState(job.drive?.split ? "split" : "whole");
  const beginRef = useRef<(() => Promise<string>) | null>(null);
  const connection = storage === storeOf(job) ? known : undefined; // of what is chosen now
  const only = onlyFiles({ type: job.type, method: method as Job["method"] });
  const split = !only && chosen === "split";
  const drive = storage === "drive";
  const kind = Object.hasOwn(BUCKETS, storage) ? storage as S3["kind"] : undefined;

  return (
    <>
      <label>{copy ? "영구 저장소 위치" : "백업 파일 저장 위치"}
        <select name="storage" value={storage} onChange={(e) => { const { value } = e.target; resize(e.currentTarget, () => { setStorage(value); onStore(value); }); }}>
          <option value="folder">폴더</option>
          <option value="drive">구글 드라이브 API</option>
          {(Object.keys(BUCKETS) as S3["kind"][]).map((k) => <option key={k} value={k}>{CLOUDS[k]}</option>)}
        </select>
      </label>
      {drive && <Connect job={job} place={place} saved={saved} lent={lent} connection={connection} beginRef={beginRef} />}
      {(kind === "onedrive" || kind === "dropbox") && <SignAt key={`sign ${kind}`} job={job} kind={kind} connection={connection} beginRef={beginRef} />}
      <div hidden={drive || !!kind}>
        {folderField ?? <CheckField job={job.id.startsWith("depot-" + OURS) ? job.id : undefined} name="dest" text={copy ? "영구 저장소 폴더" : "백업 파일 폴더"} defaultValue={job.dest} store={job.dest} use="save" />}
      </div>
      <GoogleDrive job={job} saved={saved} lent={lent} connection={connection} hidden={!drive} beginRef={beginRef} />
      {/* Every kind has fields of its own; another one starts empty. */}
      {kind && <Bucket key={kind} job={job} kind={kind} connection={connection} beginRef={beginRef} />}
      {/* A folder goes up as it is: nothing to choose. */}
      {only && (drive || kind) && <p>동일한 폴더로 업로드<input type="hidden" name="upload" value="files" /></p>}
      <div className={styles.pair} hidden={!!only || (!drive && !kind)}>
        <label>올리는 방법
          <select name="upload" value={chosen} disabled={!!only} onChange={(e) => setChosen(e.target.value)}>
            <option value="whole">통 zip</option>
            <option value="split">분할 zip</option>
          </select>
        </label>
        <Dim off={!split} why="분할 zip에서 사용"><label>파일당 최대 용량(GB)<input name="splitGb" type="number" min={1} max={MOST.splitGb} defaultValue={job.drive?.split ? job.drive.splitGb : START.splitGb} disabled={!split} /></label></Dim>
      </div>
      {/* Who knows how needs none of this, so it comes last. */}
      {(drive || kind) && <HowTo of={kind ? CLOUDS[kind] : "구글 드라이브 API"} url={kind ? BUCKETS[kind].guide : GOOGLE.guide} />}
    </>
  );
}

const WAYS = ["공용 저장소로 변경", "개별 저장소로 변경"];
// One place of a backup: its own, or one of the stores that all can use. What was typed for the other one stays in the page.
function OnePlace({ place = FIRST_PLACE, gone, off, toggle, blocked, called, ownName, onName, first, isNew, initialShare, onStore, onRemove, ...its }: One & { called: string; ownName: string; onName?: (name: string) => Promise<void>; first: boolean; isNew?: boolean; initialShare?: boolean; gone: boolean; off: boolean; toggle: (at: HTMLElement) => void; blocked: string; onRemove: () => void }) {
  const { job } = its, { pc, rooms, id: jobId } = job as JobView, depots = useDepots(pc);
  const [open, setOpen] = useFold(`set ${pc ?? ""} ${jobId} ${place}`, first, first);
  const [share, setShare] = useState(initialShare ?? !!job.depot);
  const [id, setId] = useState(job.depot?.id ?? "");
  const [there, setThere] = useState("");
  const mine = job.depot ? { ...job, dest: "", address: "", drive: undefined } : job; // a folder or an account of a store for all is never offered as its own
  const [own, setOwn] = useState<string>(storeOf(mine));
  const [filled, setFilled] = useState(() => (job.depot ? EMPTY : filledOf(job))); // its own, as filled in now
  const depot = depots.find((d) => d.id === id);
  const fields = useRef<HTMLDivElement>(null), look = () => { setTimeout(() => { if (fields.current) setFilled(filledIn(fields.current)); }); };
  const choose = (next: boolean, one = id) => { setShare(next); setId(one); onStore(next ? storeOf(depots.find((d) => d.id === one) ?? {}) : own); };
  const kept = !job.depot && !share && storeOf(job) === own && JSON.stringify(filled) === JSON.stringify(filledOf(job));
  const tail = useEndFolder(job, id, job.depot);
  const stays = share && !!tail.original && tail.sub === tail.original.sub, where = share ? depot && (stays ? filledOf(job) : inDepot(depot, job, tail.sub)) : filled; // where it is, or would be
  const way = useWay(job.id, where?.address ?? "", stays || !share ? job.drive : undefined);
  return (
    <Part data-place={gone || place !== FIRST_PLACE ? place : undefined} data-removing={gone || undefined} data-called={called} open={open} onOpen={setOpen} title={<h4><Label name={called} own={ownName} about="저장 위치 이름 변경" onKeep={may("edit") ? onName ?? ((called) => ask(`/api/jobs/${jobId}`, "PUT", { place, called })) : undefined} />{isNew && <New />}</h4>}
      brief={<Lies account={share ? depot && <CloudAccount pc={pc} drive={depot.drive} of={storeAccount(depot.id)} /> : !job.depot && storeOf(job) === own && <CloudAccount pc={pc} drive={job.drive} of={placeAccount(jobId, place)} />} filled={where} way={share && depot ? (stays ? way : undefined) ?? wayIn(depot, job, tail.sub) : way} called={share ? depot?.title : undefined} room={share ? depot?.room : kept ? rooms?.[place] : undefined} />}
      tools={<><input type="hidden" name="share" value={share ? "yes" : "no"} />
        <input type="hidden" name="placeOff" value={off ? "yes" : "no"} />
        <button type="button" className={part.change} onClick={(e) => { const at = e.currentTarget; if (!open) setOpen(true); swap(at, () => choose(!share)); }}><Sign of="swap" /><Steady of={WAYS} now={WAYS[Number(share)]} /></button>
        <label className={`${styles.toggle} ${part.power}`}>
          <input type="checkbox" role="switch" aria-label={called} checked={!off} onChange={(e) => toggle(e.currentTarget)} />
          <Steady of={["활성", "비활성"]} now={off ? "비활성" : "활성"} />
        </label>
        <button type="button" {...block(blocked)} onClick={onRemove}><Sign of="remove" />삭제</button></>}>
      {onName && ownName && <input type="hidden" name="placeName" value={ownName} />}
      <Either share={share}
        own={<div className={styles.fields} ref={fields} onInput={look} onChange={look}>
          <PlaceFields {...its} job={mine} place={place} onStore={(store) => { setOwn(store); onStore(store); look(); }} />
          <Give job={job} called={called} what={{ place }} onDone={(one, there = "") => { setThere(there); choose(true, one); }} />
        </div>}
        shared={<>
          <Choice place={place} tail={tail} job={job} id={id} name="depot" now={job.depot?.id && job.depot.id === id ? job : undefined} onPick={(one) => { setThere(""); choose(true, one); }} />
          <Joined there={there} />
        </>} />
    </Part>
  );
}

export type Extra = { id: string; job: Job }; // one of the places after the first

// begun: every part starts open; locked, clouds: one of the places is a folder, or a cloud.
type Props = One & { more: Extra[]; connections: Record<string, Drive["connection"]>; onMore: (id: string, store: string) => void; onAdd: () => string; onRemove: (id: string) => void; locked: boolean; clouds: boolean; begun: boolean };

// All places the backup goes to. The button for one more stands above them, so that it stays where it is.
export default function Storage({ more, connections, onMore, onAdd, onRemove, locked, clouds, begun, ...first }: Props) {
  // Another place of this backup that has a client for Google already lends it, as another backup does.
  const own = [first.job, ...more.map((p) => p.job)].find(({ drive }) => drive?.hasSecret && !drive.s3)?.drive;
  const primary = first.place ?? FIRST_PLACE;
  const all = [{ id: primary, job: first.job }, ...more];
  const { list, isNew, drop } = useComing(all, onRemove);
  const [off, setOff] = useState(() => new Set(all.filter((p) => p.job.placeOff).map((p) => p.id)));
  const left = list.filter((p) => !p.gone);
  const active = left.filter((p) => !off.has(p.id));
  const current = useContext(Live);
  const busy = current && (current.status === "running" || current.status === "queued" || current.drilling || (current.copying && !current.copying.ended)) ? "백업, 복사 또는 복원 훈련 중" : "";
  const reason = (id: string) => busy || (!off.has(id) && active.length === 1 ? "켜진 저장 위치 한 곳 필요" : "");
  const toggle = (id: string, at: HTMLElement) => {
    const why = reason(id);
    if (why) return explain(at, why);
    const next = new Set(off);
    if (off.has(id)) next.delete(id); else next.add(id);
    setOff(next);
  };
  const live = current ?? first.job;
  const [pending, setPending] = useState<Record<string, string>>({});
  const unsaved = (id: string) => id !== FIRST_PLACE && isNew(id) && !placesOf(live).some((p) => p.id === id);
  const nameOf = (id: string) => (unsaved(id) ? pending[id] : live.called?.[id]) ?? "";
  const aside = new Set(live.more?.flatMap((p) => (p.aside && off.has(p.id) ? [p.id] : []))), ordinary = all.filter(({ id }) => !aside.has(id)); // that for the backup before a restore is neither counted nor numbered
  const names = all.map(({ id }) => nameOf(id) || (aside.has(id) ? ASIDE : `저장 위치 ${ordinary.findIndex((p) => p.id === id) + 1}`));
  const [initialShares, setInitialShares] = useState<Record<string, boolean>>({});
  const count = ordinary.length, limit = most().places;
  const full = count >= limit && `최대 ${limit}개`;
  function add(e: React.MouseEvent<HTMLElement>, shared: boolean) {
    const all = e.currentTarget.closest<HTMLElement>("[data-storage]")!;
    let id = "";
    unfold(all);
    flushSync(() => {
      id = onAdd();
      setInitialShares((all) => ({ ...all, [id]: shared }));
    });
    arrive(all.querySelector<HTMLElement>(`[data-place="${id}"]`));
  }
  return (
    <Numbered data-storage title={<>백업 저장소 설정<small>({count}/{limit})</small></>}
      brief={() => { const its = names.filter((_, i) => !aside.has(all[i].id)); return [...its.slice(0, 2), ...(its.length > 2 ? [`외 ${its.length - 2}곳`] : [])]; }}
      tools={<>
        <button type="button" className={styles.primary} {...block(full)} onClick={(e) => add(e, false)}><Sign of="add" /><span data-add>개별 저장소 추가</span><span aria-hidden="true" data-short>개별</span></button>
        <button type="button" className={styles.primary} {...block(full)} onClick={(e) => add(e, true)}><Sign of="add" /><span data-add>공용 저장소 추가</span><span aria-hidden="true" data-short>공용</span></button>
      </>}>
      <Rows>
        {list.map(({ id, job, gone }, i) => (
          <Row key={id} gone={gone} fresh={isNew(id)}>
            <OnePlace job={job} place={id} initialShare={initialShares[id]} first={begun || isNew(id)} isNew={isNew(id)} called={names[i]} ownName={nameOf(id)}
              gone={gone} off={off.has(id)} toggle={(at) => toggle(id, at)} blocked={busy || (left.length <= 1 ? "저장 위치 한 곳 필요" : reason(id))}
              onName={unsaved(id) ? async (name) => setPending((all) => ({ ...all, [id]: name })) : undefined} lender={own ?? first.lender} method={first.method} connection={connections[id]} onStore={(store) => onMore(id, store)} onRemove={() => drop(id)} />
          </Row>
        ))}
      </Rows>
      <Lock job={first.job} method={first.method} clouds={clouds} />
      {locked && <Locked />}
    </Numbered>
  );
}
