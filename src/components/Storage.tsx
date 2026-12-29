import { MOST, START } from "@/lib/limits";
import { ask } from "./ask";
import { forPc, me } from "./me";
import { useEffect, useId, useRef, useState } from "react";
import type { Drive, Job, S3 } from "@/lib/types";
import { CLOUDS, onlyFiles } from "@/lib/steps";
import Caption from "./Caption";
import CheckField from "./CheckField";
import { Choose, Region } from "./Choose";
import { Sign } from "./Icon";
import { BUCKETS } from "./places";
import SignAt from "./SignAt";
import About from "./About";
import { giveBack, glide } from "./glide";
import Locked from "./Locked";
import styles from "./Backups.module.css";

const STATE = {
  none: { text: "연결 안 됨", tone: styles.off },
  ok: { text: "연결됨", tone: styles.ok },
  expired: { text: "다시 연결 필요", tone: styles.failed },
};

const CLIENTS = "https://console.cloud.google.com/auth/clients";
const MY_DRIVE = "https://drive.google.com/drive/my-drive";

// Opens the page where the value of a field is found.
function Source({ url, of, word = "열기", onClick }: { url: string; of: string; word?: string; onClick?: React.MouseEventHandler<HTMLAnchorElement> }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${of}: ${word}`} onClick={onClick}>{word}</a>;
}

const GOOGLE_GUIDE = "https://developers.google.com/workspace/guides/create-credentials#desktop-app";
const Guide = ({ url }: { url: string }) => <p className={styles.guide}><a href={url} target="_blank" rel="noopener noreferrer"><Sign of="open" />사용법 보기</a></p>;

// What a new one starts with. A plain folder needs no second copy on this PC when it goes up as it is.
export const startsAsFiles = (job: Job) => (job.drive ? !!job.drive.files : job.type === "folder");
export const startsOnDrive = (job: Job) => !!job.drive; // a new backup starts with a folder

const WAYS: Record<string, string> = { whole: "ZIP 파일 하나", split: "ZIP 파일 분할", files: "폴더 그대로 올리기" };
const ONLY: Record<string, string> = { whole: "ZIP 파일 하나로 올림", files: "폴더가 있는 상태 그대로 올림" };

// Where the backup goes: a folder, or Google Drive. The unused half stays in the page, hidden, so switching does not lose what was typed.
export default function Storage({ job, lender, method, connection, temp, onDrive, onFiles }: { job: Job; lender?: Drive; method: string; connection?: Drive["connection"]; temp: React.ReactNode; onDrive: (to: string) => void; onFiles: (on: boolean) => void }) {
  const id = useId();
  const s3 = job.drive?.s3;
  const saved = s3 ? undefined : job.drive;
  const { type } = job;
  const lent = !saved?.hasSecret && !lender?.s3 && lender; // another card has them already
  const [storage, setStorage] = useState<string>(s3?.kind ?? (startsOnDrive(job) ? "drive" : "folder"));
  const [chosen, setChosen] = useState(startsAsFiles(job) ? "files" : job.drive?.split ? "split" : "whole");
  const only = onlyFiles({ type, method: method as Job["method"] });
  const upload = only ? "files" : (chosen === "files" && method !== "copy") || (chosen === "split" && storage !== "drive") ? "whole" : chosen; // only a folder can go up as a folder
  const split = upload === "split";
  const ways = [...(only ? [] : ["whole"]), ...(!only && storage === "drive" ? ["split"] : []), ...(method === "copy" || only ? ["files"] : [])];
  const [edits, setEdits] = useState(0); // of the client ID and secret, which are tested as a pair
  const drive = storage === "drive";
  const kind = Object.hasOwn(BUCKETS, storage) ? storage as S3["kind"] : undefined;
  const asks = BUCKETS[kind ?? "aws"];
  const kept = s3?.kind === kind ? s3 : undefined; // what was saved, but only for the same place
  const box = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState({ text: "", at: connection });
  const setNote = (text: string) => setSaid({ text, at: connection });
  const note = said.at === connection ? said.text : ""; // out of date once the connection changes

  useEffect(() => giveBack, []);

  async function connect() {
    const value = (name: string) => box.current!.querySelector<HTMLInputElement>(`[name=${name}]`)!.value.trim();
    if (!saved || value("clientId") !== saved.clientId || value("clientSecret")) return setNote("저장한 뒤 설정을 다시 열면 연결 가능");
    setNote("");
    const page = window.open("", "_blank"); // opened before waiting, or the browser blocks it
    try {
      const { url } = await ask<{ url: string }>(`/api/jobs/${job.id}/connect`, "POST");
      if (page) {
        page.opener = null;
        page.location.replace(url);
        setNote("새 창에서 구글 로그인과 허용 대기 중");
      } else setNote("새 창 차단됨. 브라우저에서 이 페이지의 팝업 허용 필요");
    } catch (e) {
      page?.close();
      setNote((e as Error).message);
    }
  }

  return (
    <div className={styles.group} data-storage>
      <h3>저장 위치 설정</h3>
      <label>백업 파일 저장 위치
        <select name="storage" value={storage} onChange={(e) => { const { value } = e.target, field = e.currentTarget; glide(field, () => [field.closest<HTMLElement>("[data-storage]")], () => { setStorage(value); onDrive(value); }); }}>
          <option value="folder">폴더</option>
          <option value="drive">구글 드라이브 API</option>
          {(Object.keys(BUCKETS) as S3["kind"][]).map((k) => <option key={k} value={k}>{CLOUDS[k]}</option>)}
        </select>
      </label>
      {drive && <div className={styles.connect}>
        <button type="button" onClick={connect}>구글 드라이브 연결</button>
        {lent && lent.connection === "ok" && connection !== "ok" ? <p className={styles.ok}>저장하면 다른 백업의 연결을 같이 씀</p> : <p className={STATE[connection ?? "none"].tone}>{STATE[connection ?? "none"].text}</p>}
        {note && <p className={styles.example} role="status">{note}</p>}
      </div>}
      {(kind === "onedrive" || kind === "dropbox") && <SignAt key={`sign ${kind}`} job={job} kind={kind} connection={connection} />}
      {temp}
      <div hidden={drive || !!kind}>
        <CheckField name="dest" text="백업 파일 폴더" example={forPc("예: E:\\백업\\이름", me.system === "mac" ? "예: /Volumes/백업/이름" : "예: /mnt/backup/이름")} defaultValue={job.dest} use="save" />
      </div>
      <div className={styles.fields} hidden={!drive} ref={box}>
        <div className={styles.pair}>
          <CheckField text="클라이언트 ID" example="예: 숫자-글자.apps.googleusercontent.com" name="clientId" defaultValue={saved?.clientId || (lent ? lent.clientId : undefined)} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Source url={CLIENTS} of="클라이언트 ID" word="구글 클라우드 열기" /></CheckField>
          <CheckField text="클라이언트 보안 비밀" example={saved?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : lent ? "다른 백업에 저장된 것을 같이 씀. 비워 두면 됨" : "저장한 뒤에는 다시 보이지 않음"} name="clientSecret" placeholder={saved?.hasSecret || lent ? "•".repeat(35) : undefined} className={styles.secret} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Source url={CLIENTS} of="클라이언트 보안 비밀" word="구글 클라우드 열기" /></CheckField>
        </div>
        <CheckField text="구글 드라이브 저장 폴더 주소" example="예: https://drive.google.com/drive/folders/글자" name="driveFolder" defaultValue={saved?.folder.startsWith("https://") ? saved.folder : undefined} use="drive" job={job.id} stamp={connection} autoComplete="off" spellCheck={false}><Source url={MY_DRIVE} of="구글 드라이브 저장 폴더 주소" word="구글 드라이브 열기" onClick={(e) => { const typed = e.currentTarget.closest("[data-page]")!.querySelector<HTMLInputElement>("[name=driveFolder]")!.value.trim(); e.currentTarget.href = typed.startsWith("https://drive.google.com/") ? typed : MY_DRIVE; }} /></CheckField>
      </div>
      {/* Every kind has fields of its own; another one starts empty. */}
      {kind && <div className={styles.fields} key={kind}>
        {asks.region && <label><Caption text={asks.region.text} example={asks.region.example} />{asks.region.list ? <Region list={asks.region.list} saved={kept?.region} /> : <input name="s3Region" defaultValue={kept?.region} autoComplete="off" spellCheck={false} />}</label>}
        <div className={styles.field}>
          <div className={styles.head}><label htmlFor={`${id}-access`}><Caption text={asks.access} example={asks.example ?? ""} /></label>{!asks.secret && <Source url={asks.url} of={asks.access} />}</div>
          <input id={`${id}-access`} name="s3AccessKey" defaultValue={kept?.accessKey} autoComplete="off" spellCheck={false} />
        </div>
        {asks.secret && <div className={styles.field}>
          <div className={styles.head}><label htmlFor={`${id}-secret`}><Caption text={asks.secret} example={kept && job.drive?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : "저장한 뒤에는 다시 보이지 않음"} /></label><Source url={asks.url} of={asks.secret} /></div>
          <input id={`${id}-secret`} name="s3SecretKey" placeholder={kept && job.drive?.hasSecret ? "•".repeat(35) : undefined} className={styles.secret} autoComplete="off" spellCheck={false} />
        </div>}
        {asks.bucket && <CheckField text={asks.bucket} example="찾아보기를 누르면 만들어 둔 것이 나옴" name="s3Bucket" defaultValue={kept?.bucket} use="s3" job={job.id} autoComplete="off" spellCheck={false}><Choose use="s3" into="s3Bucket" title={asks.bucket} job={job.id} /></CheckField>}
        {(kind === "onedrive" || kind === "dropbox") ? <CheckField text="안에 만들 폴더" example="비워 두면 맨 위에 저장. 없으면 자동 생성" name="s3Prefix" defaultValue={kept ? kept.prefix : "backup"} use="s3" job={job.id} stamp={connection} autoComplete="off" spellCheck={false} /> : <label><Caption text="안에 만들 폴더" example="비워 두면 맨 위에 저장. 없으면 자동 생성" /><input name="s3Prefix" defaultValue={kept?.prefix} autoComplete="off" spellCheck={false} /></label>}
      </div>}
      <div hidden={!drive && !kind}>
      <div className={styles.pair}>
        {/* With only one way there is nothing to choose: it is told in one line. */}
        {ways.length === 1 ? <p>{ONLY[upload]}<input type="hidden" name="upload" value={upload} /></p> : <label>올리는 방법
            <select name="upload" value={upload} onChange={(e) => { setChosen(e.target.value); onFiles(e.target.value === "files"); }}>
              {ways.map((way) => <option key={way} value={way}>{WAYS[way]}</option>)}
            </select>
          </label>}
        <label hidden={!split}><Caption text="압축 파일 하나당 최대 용량 (GB)" example="예: 10 → 10GB보다 크면 10GB씩 나눠 올림" /><input name="splitGb" type="number" min={1} max={MOST.splitGb} defaultValue={job.drive?.split ? job.drive.splitGb : START.splitGb} disabled={!split} /></label>
      </div>
      </div>
      {/* Who knows how needs none of this, so it comes last. */}
      {drive && <Guide url={GOOGLE_GUIDE} />}
      {kind && <About key={`about ${kind}`} title={`${CLOUDS[kind]} 준비하는 방법`}><ul>{asks.about.map((line) => <li key={line}>{line}</li>)}</ul><Guide url={asks.guide} /></About>}
      {storage === "folder" && <Locked />}
    </div>
  );
}
