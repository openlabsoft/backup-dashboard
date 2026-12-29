import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MOST, START } from "@/lib/limits";
import { CLOUDS, onlyFiles } from "@/lib/steps";
import type { Drive, Job, S3 } from "@/lib/types";
import About from "./About";
import styles from "./Backups.module.css";
import Bucket from "./Bucket";
import CheckField from "./CheckField";
import Dim from "./Dim";
import GoogleDrive, { Connect } from "./GoogleDrive";
import { Sign } from "./Icon";
import Locked from "./Locked";
import { forPc, systemOf, most } from "./me";
import { BUCKETS, GOOGLE } from "./places";
import { close, open, resize } from "./resize";
import SignAt from "./SignAt";
import { storeOf } from "./stores";
import { travel } from "./travel";
import { boxOf } from "./values";
import { HowTo } from "./WebLink";

// What is asked of one place.
type One = { job: Job; lender?: Drive; method: string; connection?: Drive["connection"]; onStore: (store: string) => void };

// Where the backup goes: a folder, or a cloud. The unused half stays in the page, hidden, so switching does not lose what was typed. `job`: as if it went only here.
function PlaceFields({ job, lender, method, connection: known, onStore }: One) {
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
      <label>백업 파일 저장 위치
        <select name="storage" value={storage} onChange={(e) => { const { value } = e.target; resize(e.currentTarget, () => { setStorage(value); onStore(value); }); }}>
          <option value="folder">폴더</option>
          <option value="drive">구글 드라이브 API</option>
          {(Object.keys(BUCKETS) as S3["kind"][]).map((k) => <option key={k} value={k}>{CLOUDS[k]}</option>)}
        </select>
      </label>
      {drive && <Connect job={job} saved={saved} lent={lent} connection={connection} shared={!!lender && !lender.s3 && lender.connection === "ok" && lender.clientId === saved?.clientId} beginRef={beginRef} />}
      {(kind === "onedrive" || kind === "dropbox") && <SignAt key={`sign ${kind}`} job={job} kind={kind} connection={connection} beginRef={beginRef} />}
      <div hidden={drive || !!kind}>
        <CheckField name="dest" text="백업 파일 폴더" example={forPc("예: E:\\백업\\이름", systemOf() === "mac" ? "예: /Volumes/백업/이름" : "예: /mnt/backup/이름")} defaultValue={job.dest} use="save" />
      </div>
      <GoogleDrive job={job} saved={saved} lent={lent} connection={connection} hidden={!drive} beginRef={beginRef} />
      {/* Every kind has fields of its own; another one starts empty. */}
      {kind && <Bucket key={kind} job={job} kind={kind} connection={connection} beginRef={beginRef} />}
      {/* A folder goes up as it is: nothing to choose. */}
      {only && (drive || kind) && <p>동일한 폴더로 업로드<input type="hidden" name="upload" value="files" /></p>}
      <div className={styles.pair} hidden={!!only || (!drive && !kind)}>
        <label>올리는 방법
          <select name="upload" value={chosen} disabled={!!only} onChange={(e) => setChosen(e.target.value)}>
            <option value="whole">ZIP 파일 하나</option>
            <option value="split">ZIP 파일 분할</option>
          </select>
        </label>
        <Dim off={!split}><label>{`압축 파일 하나당 최대 용량 (GB, 1~${MOST.splitGb})`}<input name="splitGb" type="number" min={1} max={MOST.splitGb} defaultValue={job.drive?.split ? job.drive.splitGb : START.splitGb} disabled={!split} /></label></Dim>
      </div>
      {/* Who knows how needs none of this, so it comes last. */}
      {drive && <HowTo of="구글 드라이브 API" url={GOOGLE.guide} />}
      {kind && <About key={`about ${kind}`} title={`${CLOUDS[kind]} 준비하는 방법`}><ul>{BUCKETS[kind].about.map((line) => <li key={line}>{line}</li>)}</ul><HowTo of={CLOUDS[kind]} url={BUCKETS[kind].guide} /></About>}
    </>
  );
}

export type Extra = { id: string; job: Job }; // one of the places after the first

// `temp`: a field that all places share.
type Props = One & { temp: React.ReactNode; more: Extra[]; connections: Record<string, Drive["connection"]>; onMore: (id: string, store: string) => void; onAdd: () => string; onRemove: (id: string) => void; locked: boolean };

// All places the backup goes to. The button for one more stands above them, so that it stays where it is.
export default function Storage({ more, connections, onMore, onAdd, onRemove, locked, temp, ...first }: Props) {
  const all = useRef<HTMLDivElement>(null);
  // Another place of this backup that has a client for Google already lends it, as another backup does.
  const own = [first.job, ...more.map((p) => p.job)].find(({ drive }) => drive?.hasSecret && !drive.s3)?.drive;
  function add() {
    let id = "";
    flushSync(() => { id = onAdd(); });
    const box = all.current?.querySelector<HTMLElement>(`[data-place="${id}"]`);
    if (!box) return;
    open(box);
    travel(box);
  }
  return (
    <div className={styles.group} data-storage data-box ref={all}>
      <div className={styles.heading}>
        <h3>저장 위치 설정</h3>
        <button type="button" disabled={more.length + 1 >= most().places} onClick={add}><Sign of="add" />{`저장 위치 추가 (${more.length + 1} / 최대 ${most().places}곳)`}</button>
      </div>
      {temp}
      <section className={styles.extra} data-box>
        <header><h4>{`저장 위치 ${1}`}</h4></header>
        <PlaceFields {...first} lender={own ?? first.lender} />
      </section>
      {more.map(({ id, job }, i) => (
        <section key={id} className={styles.extra} data-place={id} data-box>
          <header>
            <h4>{`저장 위치 ${i + 2}`}</h4>
            <button type="button" onClick={(e) => close(boxOf(e.currentTarget)!).then(() => onRemove(id))}><Sign of="remove" />삭제</button>
          </header>
          <PlaceFields job={job} lender={own ?? first.lender} method={first.method} connection={connections[id]} onStore={(store) => onMore(id, store)} />
        </section>
      ))}
      {locked && <Locked />}
    </div>
  );
}
