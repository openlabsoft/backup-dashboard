import { useState } from "react";
import { MOST, START } from "@/lib/limits";
import { CLOUDS, onlyFiles } from "@/lib/steps";
import type { Drive, Job, S3 } from "@/lib/types";
import About from "./About";
import styles from "./Backups.module.css";
import Bucket from "./Bucket";
import CheckField from "./CheckField";
import Dim from "./Dim";
import GoogleDrive, { Connect } from "./GoogleDrive";
import Locked from "./Locked";
import { forPc, me } from "./me";
import { BUCKETS, GOOGLE } from "./places";
import { resize } from "./resize";
import SignAt from "./SignAt";
import { HowTo } from "./WebLink";

export const startsOnDrive = (job: Job) => !!job.drive; // a new backup starts with a folder

const WAYS: Record<string, string> = { whole: "ZIP 파일 하나", split: "ZIP 파일 분할" };

// Where the backup goes: a folder, or Google Drive. The unused half stays in the page, hidden, so switching does not lose what was typed.
export default function Storage({ job, lender, method, connection, temp, onDrive }: { job: Job; lender?: Drive; method: string; connection?: Drive["connection"]; temp: React.ReactNode; onDrive: (to: string) => void }) {
  const s3 = job.drive?.s3;
  const saved = s3 ? undefined : job.drive;
  const { type } = job;
  const lent = !saved?.hasSecret && !lender?.s3 && lender; // another card has them already
  const [storage, setStorage] = useState<string>(s3?.kind ?? (startsOnDrive(job) ? "drive" : "folder"));
  const [chosen, setChosen] = useState(job.drive?.split ? "split" : "whole");
  const only = onlyFiles({ type, method: method as Job["method"] });
  const upload = only ? "files" : chosen;
  const split = upload === "split";
  const ways = only ? ["files"] : ["whole", "split"];
  const drive = storage === "drive";
  const kind = Object.hasOwn(BUCKETS, storage) ? storage as S3["kind"] : undefined;

  return (
    <div className={styles.group} data-storage data-box>
      <h3>저장 위치 설정</h3>
      <label>백업 파일 저장 위치
        <select name="storage" value={storage} onChange={(e) => { const { value } = e.target; resize(e.currentTarget, () => { setStorage(value); onDrive(value); }); }}>
          <option value="folder">폴더</option>
          <option value="drive">구글 드라이브 API</option>
          {(Object.keys(BUCKETS) as S3["kind"][]).map((k) => <option key={k} value={k}>{CLOUDS[k]}</option>)}
        </select>
      </label>
      {drive && <Connect job={job} saved={saved} lent={lent} connection={connection} />}
      {(kind === "onedrive" || kind === "dropbox") && <SignAt key={`sign ${kind}`} job={job} kind={kind} connection={connection} />}
      {temp}
      <div hidden={drive || !!kind}>
        <CheckField name="dest" text="백업 파일 폴더" example={forPc("예: E:\\백업\\이름", me.system === "mac" ? "예: /Volumes/백업/이름" : "예: /mnt/backup/이름")} defaultValue={job.dest} use="save" />
      </div>
      <GoogleDrive job={job} saved={saved} lent={lent} connection={connection} hidden={!drive} />
      {/* Every kind has fields of its own; another one starts empty. */}
      {kind && <Bucket key={kind} job={job} kind={kind} connection={connection} />}
      <div hidden={!drive && !kind}>
      <div className={styles.pair}>
        {only && <input type="hidden" name="upload" value="files" />}
        <Dim off={!!only}><label>올리는 방법
          <select name={only ? undefined : "upload"} value={upload} onChange={(e) => setChosen(e.target.value)}>
            {ways.map((way) => <option key={way} value={way}>{WAYS[way]}</option>)}
          </select>
        </label></Dim>
        <Dim off={!split}><label>압축 파일 하나당 최대 용량 (GB)<input name="splitGb" type="number" min={1} max={MOST.splitGb} defaultValue={job.drive?.split ? job.drive.splitGb : START.splitGb} disabled={!split} /></label></Dim>
      </div>
      </div>
      {/* Who knows how needs none of this, so it comes last. */}
      {drive && <HowTo url={GOOGLE.guide} />}
      {kind && <About key={`about ${kind}`} title={`${CLOUDS[kind]} 준비하는 방법`}><ul>{BUCKETS[kind].about.map((line) => <li key={line}>{line}</li>)}</ul><HowTo url={BUCKETS[kind].guide} /></About>}
      {storage === "folder" && <Locked />}
    </div>
  );
}
