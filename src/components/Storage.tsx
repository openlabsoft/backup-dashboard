import { useRef, useState } from "react";
import type { Drive, Job, JobType } from "@/lib/types";
import { onlyFiles } from "@/lib/steps";
import Caption from "./Caption";
import CheckField from "./CheckField";
import styles from "./Backups.module.css";

const STATE = {
  none: { text: "연결 안 됨", tone: styles.off },
  ok: { text: "연결됨", tone: styles.ok },
  expired: { text: "다시 연결 필요", tone: styles.failed },
};

const CLIENTS = "https://console.cloud.google.com/auth/clients";
const AUDIENCE = "https://console.cloud.google.com/auth/audience";
const MY_DRIVE = "https://drive.google.com/drive/my-drive";

// Opens the page where the value of a field is found.
function Source({ url, of }: { url: string; of: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${of} 받아 오는 곳 (새 창)`}>받아 오는 곳</a>;
}

// What a new one starts with. A plain folder needs no second copy on this PC when it goes up as it is.
export const startsAsFiles = (job: Job) => (job.drive ? !!job.drive.files : job.type === "folder");
export const startsOnDrive = (job: Job) => !!job.drive || (job.type === "gitea" && job.configFile === undefined);

const OF: Record<JobType, string> = { folder: "폴더", perforce: "서버 데이터 폴더", svn: "SVN 저장소", gitea: "Gitea 폴더", forgejo: "Forgejo", gitlab: "GitLab" };

// What arrives in Drive, for each kind and way of backing up and of uploading. The rest of the page only names them.
const file = (type: JobType, method: string) => (type === "forgejo" ? "Forgejo가 만든 압축 파일(.zip)을" : method === "dump" ? "Gitea가 만든 압축 파일(.zip)을" : method === "copy" ? `${OF[type]} 전체를 압축하지 않고 .zip 파일로 묶어서, 그 파일을` : `${OF[type]} 전체를 압축한 .zip 파일을`);
const inside = (type: JobType, method: string) => (type === "gitlab" ? "GitLab이 만든 백업 파일과, 설정과 비밀키 파일을 날짜 폴더 하나에 넣어 올립니다."
  : type === "svn" ? (method === "dump" ? "저장소마다 만든 덤프 파일과 설정을 날짜 폴더 하나에 넣어 올립니다." : "저장소를 모두 날짜 폴더 하나에 넣어, 있는 그대로 올립니다.")
  : method === "checkpoint" ? "체크포인트 파일과 서버 파일을 날짜 폴더 하나에 넣어, 있는 그대로 올립니다." : `${OF[type]}를 압축하거나 묶지 않고, 폴더와 파일을 있는 그대로 하나씩 올립니다.`);
const WAYS: Record<string, string> = { whole: "통으로 올리기", split: "분할해서 올리기", files: "폴더 그대로 올리기" };
function explain(type: JobType, method: string, upload: string): string[] {
  const direct = type === "folder" ? ["이 PC에 사본을 만들지 않고 원본에서 바로 올립니다. 올리는 동안 내용이 계속 바뀌는 파일이 있으면 실패할 수 있습니다."] : [];
  if (method === "sync") return [
    ...direct,
    "드라이브에 폴더 하나를 두고, 백업할 때마다 원본과 같아지도록 바뀐 파일만 올립니다.",
    "압축하거나 묶지 않아서 원래와 똑같은 모양의 폴더로 보입니다.",
    "파일이 수천 개면 처음 올릴 때 오래 걸립니다.",
    "올리는 동안에는 이름 앞에 \"(올리는 중)\"이 붙습니다. 중간에 멈추면 다음 백업 때 이어서 올립니다.",
  ];
  if (upload === "files") return [
    inside(type, method),
    ...direct,
    "드라이브에는 폴더로 보이고, 안에 있는 파일 하나만 열어 보거나 받을 수도 있습니다.",
    "파일이 수천 개면 처음 올릴 때 오래 걸립니다. 보관 개수가 찬 뒤에는 가장 오래된 백업에서 바뀐 파일만 새로 올려 빨라집니다.",
    "중간에 멈추면 이름 앞에 \"(올리는 중)\"이 붙은 채 남고, 다음 백업 때 이어서 올립니다.",
  ];
  if (upload === "split") return [
    `${file(type, method)} 아래에 정한 용량씩 잘라서 여러 개로 올립니다. 정한 용량보다 작으면 자르지 않습니다.`,
    "드라이브에는 이름 끝에 .001, .002처럼 번호가 붙은 파일들로 보입니다.",
    "되살릴 때는 모두 내려받아 하나로 이어 붙인 뒤 풀어야 합니다. 하나라도 없으면 되살릴 수 없습니다.",
  ];
  return [
    `${file(type, method)} 자르지 않고 하나로 올립니다. 올리면서 또 압축하지는 않습니다.`,
    "드라이브에는 파일 하나로 보입니다. 안의 내용은 내려받아서 풀어야 볼 수 있습니다.",
    ...(method === "copy" ? ["압축하지 않으므로 크기는 원래 폴더와 거의 같습니다."] : []),
    "받을 파일이 하나뿐이라 되살리기 쉽습니다. 보통은 이것을 고르면 됩니다.",
  ];
}

// Where the backup goes: a folder, or Google Drive. The unused half stays in the page, hidden, so switching does not lose what was typed.
export default function Storage({ job, lender, method, connection, onDrive, onFiles }: { job: Job; lender?: Drive; method: string; connection?: Drive["connection"]; onDrive: (on: boolean) => void; onFiles: (on: boolean) => void }) {
  const saved = job.drive;
  const { type } = job;
  const lent = !saved?.hasSecret && lender; // another card has them already
  const [storage, setStorage] = useState(startsOnDrive(job) ? "drive" : "folder");
  const [chosen, setChosen] = useState(startsAsFiles(job) ? "files" : saved?.split ? "split" : "whole");
  const only = onlyFiles({ type, method: method as Job["method"] });
  const upload = only ? "files" : chosen === "files" && method !== "copy" ? "whole" : chosen; // only a folder can go up as a folder
  const split = upload === "split";
  const [edits, setEdits] = useState(0); // of the client ID and secret, which are tested as a pair
  const drive = storage === "drive";
  const box = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState({ text: "", at: connection });
  const setNote = (text: string) => setSaid({ text, at: connection });
  const note = said.at === connection ? said.text : ""; // out of date once the connection changes

  async function connect() {
    const value = (name: string) => box.current!.querySelector<HTMLInputElement>(`[name=${name}]`)!.value.trim();
    if (!saved || value("clientId") !== saved.clientId || value("clientSecret")) return setNote("먼저 저장을 누른 뒤, 설정을 다시 열어 연결하세요.");
    setNote("");
    const page = window.open("", "_blank"); // opened before waiting, or the browser blocks it
    try {
      const r = await fetch(`/api/jobs/${job.id}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error);
      if (page) {
        page.opener = null;
        page.location.replace(body.url);
        setNote("새 창에서 구글에 로그인하고 허용하세요.");
      } else setNote("새 창이 막혔습니다. 브라우저에서 이 페이지의 팝업을 허용하고 다시 누르세요.");
    } catch (e) {
      page?.close();
      setNote((e as Error).message);
    }
  }

  return (
    <div className={styles.group}>
      <h3>저장할 곳</h3>
      <label>저장 방법
        <select name="storage" value={storage} onChange={(e) => { setStorage(e.target.value); onDrive(e.target.value === "drive"); }}>
          <option value="folder">폴더</option>
          <option value="drive">구글 드라이브 API</option>
        </select>
      </label>
      <p className={styles.soft}>{drive ? "PC가 잠긴 화면이거나 윈도우에 로그인하지 않았어도 구글 드라이브에 바로 올립니다."
        : "잠긴 화면에서도 구글 드라이브에 백업하려면 구글 드라이브 API를 고르세요. G: 같은 구글 드라이브 폴더는 윈도우에 로그인해야 열려서, 자동으로 켜진 대시보드는 쓰지 못할 수 있습니다."}</p>
      <div hidden={drive}>
        <CheckField name="dest" text="저장할 위치" example="예: E:\백업\이름" defaultValue={job.dest} use="save" />
      </div>
      <div className={styles.fields} hidden={!drive} ref={box}>
        <div className={styles.pair}>
          <CheckField text="클라이언트 ID" example="예: 숫자-글자.apps.googleusercontent.com" name="clientId" defaultValue={saved?.clientId || (lent ? lent.clientId : undefined)} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Source url={CLIENTS} of="클라이언트 ID" /></CheckField>
          <CheckField text="클라이언트 보안 비밀" example={saved?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : lent ? "다른 백업에 저장된 것을 같이 씀. 비워 두면 됨" : "저장한 뒤에는 다시 보이지 않음"} name="clientSecret" placeholder={saved?.hasSecret || lent ? "•".repeat(35) : undefined} className={styles.secret} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Source url={CLIENTS} of="클라이언트 보안 비밀" /></CheckField>
        </div>
        <CheckField text="구글 드라이브 저장 폴더 주소" example="예: https://drive.google.com/drive/folders/글자" name="driveFolder" defaultValue={saved?.folder.startsWith("https://") ? saved.folder : undefined} use="drive" job={job.id} stamp={connection} autoComplete="off" spellCheck={false}><Source url={MY_DRIVE} of="구글 드라이브 저장 폴더 주소" /></CheckField>
        <div className={styles.pair}>
          <label>올리는 방법
            <select name="upload" value={upload} onChange={(e) => { setChosen(e.target.value); onFiles(e.target.value === "files"); }}>
              {!only && <option value="whole">통으로 올리기 (.zip 파일 하나)</option>}
              {!only && <option value="split">분할해서 올리기 (.zip 파일을 여러 개로 나눔)</option>}
              {(method === "copy" || only) && <option value="files">폴더 그대로 올리기 (압축도 묶기도 안 함)</option>}
            </select>
          </label>
          <div className={styles.about} aria-live="polite">
            <p>{WAYS[upload]}란?</p>
            <ul>{explain(type, method, upload).map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
          <label hidden={!split}><Caption text="압축 파일 하나당 최대 용량 (GB)" example="예: 10 → 10GB보다 크면 10GB씩 나눠 올림" /><input name="splitGb" type="number" min={1} max={5000} defaultValue={saved?.split ? saved.splitGb : 10} disabled={!split} /></label>
        </div>
        <div className={styles.connect}>
          <button type="button" onClick={connect}>구글 연결</button>
          {lent && lent.connection === "ok" && connection !== "ok" ? <p className={styles.ok}>저장하면 다른 백업의 연결을 같이 씀</p> : <p className={STATE[connection ?? "none"].tone}>{STATE[connection ?? "none"].text}</p>}
          {note && <p className={styles.example} role="status">{note}</p>}
        </div>
        <p className={styles.soft}>구글 클라우드에서 앱의 게시 상태가 &quot;테스트&quot;이면 연결이 7일 만에 끊깁니다. <a href={AUDIENCE} target="_blank" rel="noopener noreferrer">대상 화면</a>에서 &quot;앱 게시&quot;를 눌러 &quot;프로덕션&quot;으로 바꾼 뒤 구글 연결을 누르세요. 회사 계정의 &quot;내부&quot; 앱은 괜찮습니다.</p>
      </div>
    </div>
  );
}
