import { useRef, useState } from "react";
import type { Drive, Job, JobType, S3 } from "@/lib/types";
import { CLOUDS, inCloud, onlyFiles } from "@/lib/steps";
import Caption from "./Caption";
import CheckField from "./CheckField";
import { Choose, Region } from "./Choose";
import { Sign } from "./Icon";
import SignAt from "./SignAt";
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
function Source({ url, of, word = "받아 오는 곳" }: { url: string; of: string; word?: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${of} ${word} (새 창)`}>{word}</a>;
}

// How each of the others asks for its keys, by its own words, where they are found, and where it is told how.
type Asks = { region?: { text: string; example: string; list?: [string, string][] }; bucket?: string; access: string; secret?: string; example?: string; about: string[]; url: string; guide: string };
const BUCKETS: Record<S3["kind"], Asks> = {
  aws: { region: { text: "리전", example: "버킷을 만든 곳", list: [["ap-northeast-2", "서울"], ["ap-northeast-1", "도쿄"], ["ap-northeast-3", "오사카"], ["ap-east-1", "홍콩"], ["ap-east-2", "타이베이"], ["ap-southeast-1", "싱가포르"], ["ap-southeast-2", "시드니"], ["ap-southeast-3", "자카르타"], ["ap-southeast-4", "멜버른"], ["ap-southeast-5", "말레이시아"], ["ap-southeast-6", "뉴질랜드"], ["ap-southeast-7", "태국"], ["ap-south-1", "뭄바이"], ["ap-south-2", "하이데라바드"], ["us-east-1", "미국 버지니아"], ["us-east-2", "미국 오하이오"], ["us-west-1", "미국 캘리포니아"], ["us-west-2", "미국 오리건"], ["ca-central-1", "캐나다 중부"], ["ca-west-1", "캐나다 서부"], ["mx-central-1", "멕시코"], ["sa-east-1", "상파울루"], ["eu-central-1", "프랑크푸르트"], ["eu-central-2", "취리히"], ["eu-west-1", "아일랜드"], ["eu-west-2", "런던"], ["eu-west-3", "파리"], ["eu-north-1", "스톡홀름"], ["eu-south-1", "밀라노"], ["eu-south-2", "스페인"], ["il-central-1", "텔아비브"], ["me-south-1", "바레인"], ["me-central-1", "아랍에미리트"], ["af-south-1", "케이프타운"]] }, bucket: "버킷 이름", access: "액세스 키", secret: "비밀 액세스 키", url: "https://console.aws.amazon.com/iam/home#/users", guide: "https://docs.aws.amazon.com/AmazonS3/latest/userguide/GetStartedWithS3.html", about: ["버킷을 먼저 만들고, 그 버킷에 읽고 쓰고 지울 수 있는 IAM 사용자의 액세스 키를 넣으세요."] },
  naver: { region: { text: "리전", example: "버킷을 만든 곳", list: [["kr-standard", "한국"], ["us-standard", "미국 서부"], ["sg-standard", "싱가포르"], ["jp-standard", "일본"], ["de-standard", "독일"]] }, bucket: "버킷 이름", access: "Access Key ID", secret: "Secret Key", url: "https://www.ncloud.com/mypage/manage/authkey", guide: "https://guide.ncloud-docs.com/docs/objectstorage-start", about: ["네이버 클라우드 플랫폼의 Object Storage에 저장합니다. 네이버 마이박스와는 다른 것입니다.", "Object Storage에서 버킷을 먼저 만들고, 마이페이지의 인증키 관리에서 만든 키를 넣으세요."] },
  b2: { region: { text: "리전", example: "버킷의 Endpoint에 나오는 s3. 다음 글자", list: [["us-west-004", "미국 서부"], ["us-west-002", "미국 서부"], ["us-west-001", "미국 서부"], ["us-west-000", "미국 서부"], ["us-east-005", "미국 동부"], ["ca-east-006", "캐나다 동부"], ["eu-central-003", "네덜란드"]] }, bucket: "버킷 이름", access: "keyID", secret: "applicationKey", url: "https://secure.backblaze.com/app_keys.htm", guide: "https://www.backblaze.com/docs/cloud-storage-create-and-manage-app-keys", about: ["Application Keys에서 새로 만든 키를 넣으세요. 처음부터 있는 마스터 키는 쓸 수 없습니다.", "버킷의 Lifecycle Settings를 \"Keep only the last version of the file\"로 바꾸세요. 그대로 두면 지운 백업이 숨겨진 채 남아 요금이 나옵니다."] },
  wasabi: { region: { text: "리전", example: "버킷을 만든 곳", list: [["ap-northeast-1", "도쿄"], ["ap-northeast-2", "오사카"], ["ap-southeast-1", "싱가포르"], ["ap-southeast-2", "시드니"], ["us-east-1", "미국 버지니아"], ["us-east-2", "미국 버지니아"], ["us-central-1", "미국 텍사스"], ["us-west-1", "미국 오리건"], ["us-west-2", "미국 캘리포니아"], ["ca-central-1", "토론토"], ["eu-central-1", "암스테르담"], ["eu-central-2", "프랑크푸르트"], ["eu-west-1", "영국"], ["eu-west-2", "파리"], ["eu-west-3", "영국"], ["eu-south-1", "밀라노"]] }, bucket: "버킷 이름", access: "Access Key", secret: "Secret Key", url: "https://console.wasabisys.com/access_keys", guide: "https://docs.wasabi.com/docs/creating-a-user-account-and-access-key", about: ["지운 파일도 정해진 최소 기간만큼은 요금이 나올 수 있습니다. 와사비의 요금 안내를 먼저 확인하세요."] },
  r2: { region: { text: "계정 ID", example: "S3 API 주소에서 .r2.cloudflarestorage.com 앞에 있는 글자" }, bucket: "버킷 이름", access: "Access Key ID", secret: "Secret Access Key", url: "https://dash.cloudflare.com/?to=/:account/r2/api-tokens", guide: "https://developers.cloudflare.com/r2/api/tokens/", about: ["R2의 API 토큰을 \"Object Read & Write\" 권한으로 만들면 나오는 키를 넣으세요."] },
  azure: { bucket: "컨테이너 이름", access: "저장소 계정 이름", secret: "계정 키", url: "https://portal.azure.com/#browse/Microsoft.Storage%2FStorageAccounts", guide: "https://learn.microsoft.com/azure/storage/blobs/storage-quickstart-blobs-portal", about: ["애저의 Blob Storage에 저장합니다. 원드라이브와는 다른 것입니다.", "저장소 계정에 컨테이너를 먼저 만들고, 계정의 액세스 키 화면에 있는 key1이나 key2를 넣으세요."] },
  onedrive: { access: "앱 ID", example: "예: 12345678-90ab-cdef-1234-567890abcdef", url: "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade", guide: "https://learn.microsoft.com/entra/identity-platform/quickstart-register-app", about: ["처음 한 번, 마이크로소프트에 앱을 등록해야 합니다. 등록할 때 계정 종류는 회사 계정과 개인 계정을 모두 허용하는 것으로 고르세요.", "등록한 앱의 인증 화면에서 \"공용 클라이언트 흐름 허용\"을 켜고, 개요 화면의 애플리케이션 ID를 아래에 넣으세요.", "저장한 뒤 설정을 다시 열어 연결하기를 누르고 로그인합니다. 비밀번호는 이 프로그램에 넣지 않습니다.", "지운 백업은 원드라이브 휴지통으로 가고, 거기서도 용량을 차지할 수 있습니다.", "회사용 원드라이브는 오피스 파일을 올리면 내용을 조금 고쳐서 실패할 수 있습니다. 그때는 압축해서 올리는 방법을 고르세요."] },
  dropbox: { access: "앱 키", example: "앱의 Settings에 있는 App key", url: "https://www.dropbox.com/developers/apps", guide: "https://www.dropbox.com/developers/reference/getting-started", about: ["처음 한 번, 드롭박스에서 앱을 만들어야 합니다. Create app에서 Scoped access를 고르세요.", "앱의 Permissions에서 files.metadata.read, files.content.read, files.content.write를 켜고 Submit을 누르세요. 그다음 Settings의 App key를 아래에 넣으세요.", "저장한 뒤 설정을 다시 열어 연결하기를 누르고 로그인합니다. 비밀번호는 이 프로그램에 넣지 않습니다.", "desktop.ini처럼 드롭박스가 받지 않는 파일이 있으면 실패합니다. 그때는 압축해서 올리는 방법을 고르세요."] },
};
const GOOGLE_GUIDE = "https://developers.google.com/workspace/guides/create-credentials#desktop-app";
const Guide = ({ url }: { url: string }) => <p className={styles.guide}><a href={url} target="_blank" rel="noopener noreferrer"><Sign of="open" />사용법 보기</a></p>;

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
function explain(type: JobType, method: string, upload: string, bucket = false): string[] {
  const direct = type === "folder" ? ["이 PC에 사본을 만들지 않고 원본에서 바로 올립니다. 올리는 동안 내용이 계속 바뀌는 파일이 있으면 실패할 수 있습니다."] : [];
  if (method === "sync") return [
    ...direct,
    "드라이브에 폴더 하나를 두고, 백업할 때마다 원본과 같아지도록 바뀐 파일만 올립니다.",
    "압축하거나 묶지 않아서 원래와 똑같은 모양의 폴더로 보입니다.",
    "파일이 수천 개면 처음 올릴 때 오래 걸립니다.",
    bucket ? "중간에 멈추면 다음 백업 때 이어서 올립니다." : "올리는 동안에는 이름 앞에 \"(올리는 중)\"이 붙습니다. 중간에 멈추면 다음 백업 때 이어서 올립니다.",
  ];
  if (upload === "files") return [
    inside(type, method),
    ...direct,
    "드라이브에는 폴더로 보이고, 안에 있는 파일 하나만 열어 보거나 받을 수도 있습니다.",
    bucket ? "파일이 수천 개면 처음 올릴 때 오래 걸립니다. 두 번째부터는 바뀐 파일만 올리고, 나머지는 저장소 안에서 복사해서 빠릅니다." : "파일이 수천 개면 처음 올릴 때 오래 걸립니다. 보관 개수가 찬 뒤에는 가장 오래된 백업에서 바뀐 파일만 새로 올려 빨라집니다.",
    bucket ? "중간에 멈추면 다음 백업 때 이어서 올립니다." : "중간에 멈추면 이름 앞에 \"(올리는 중)\"이 붙은 채 남고, 다음 백업 때 이어서 올립니다.",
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
export default function Storage({ job, lender, method, connection, onDrive, onFiles }: { job: Job; lender?: Drive; method: string; connection?: Drive["connection"]; onDrive: (to: string) => void; onFiles: (on: boolean) => void }) {
  const s3 = job.drive?.s3;
  const saved = s3 ? undefined : job.drive;
  const { type } = job;
  const lent = !saved?.hasSecret && !lender?.s3 && lender; // another card has them already
  const [storage, setStorage] = useState<string>(s3?.kind ?? (startsOnDrive(job) ? "drive" : "folder"));
  const [chosen, setChosen] = useState(startsAsFiles(job) ? "files" : job.drive?.split ? "split" : "whole");
  const only = onlyFiles({ type, method: method as Job["method"] });
  const upload = only ? "files" : (chosen === "files" && method !== "copy") || (chosen === "split" && storage !== "drive") ? "whole" : chosen; // only a folder can go up as a folder
  const split = upload === "split";
  const [edits, setEdits] = useState(0); // of the client ID and secret, which are tested as a pair
  const drive = storage === "drive";
  const kind = Object.hasOwn(BUCKETS, storage) ? storage as S3["kind"] : undefined;
  const asks = BUCKETS[kind ?? "aws"];
  const kept = s3?.kind === kind ? s3 : undefined; // what was saved, but only for the same place
  const cloud = kind ? { s3: { kind } as S3 } : undefined;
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
      <label>저장 방법
        <select name="storage" value={storage} onChange={(e) => { setStorage(e.target.value); onDrive(e.target.value); }}>
          <option value="folder">폴더</option>
          <option value="drive">구글 드라이브 API</option>
          {(Object.keys(BUCKETS) as S3["kind"][]).map((k) => <option key={k} value={k}>{CLOUDS[k]}</option>)}
        </select>
      </label>
      <p className={styles.soft}>{drive || kind ? inCloud("PC가 잠긴 화면이거나 윈도우에 로그인하지 않았어도 구글 드라이브에 바로 올립니다.", cloud)
        : "잠긴 화면에서도 구글 드라이브에 백업하려면 구글 드라이브 API를 고르세요. G: 같은 구글 드라이브 폴더는 윈도우에 로그인해야 열려서, 자동으로 켜진 대시보드는 쓰지 못할 수 있습니다."}</p>
      <div hidden={drive || !!kind}>
        <CheckField name="dest" text="저장할 위치" example="예: E:\백업\이름" defaultValue={job.dest} use="save" />
      </div>
      <div className={styles.fields} hidden={!drive} ref={box}>
        <Guide url={GOOGLE_GUIDE} />
        <div className={styles.pair}>
          <CheckField text="클라이언트 ID" example="예: 숫자-글자.apps.googleusercontent.com" name="clientId" defaultValue={saved?.clientId || (lent ? lent.clientId : undefined)} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Source url={CLIENTS} of="클라이언트 ID" /></CheckField>
          <CheckField text="클라이언트 보안 비밀" example={saved?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : lent ? "다른 백업에 저장된 것을 같이 씀. 비워 두면 됨" : "저장한 뒤에는 다시 보이지 않음"} name="clientSecret" placeholder={saved?.hasSecret || lent ? "•".repeat(35) : undefined} className={styles.secret} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Source url={CLIENTS} of="클라이언트 보안 비밀" /></CheckField>
        </div>
        <CheckField text="구글 드라이브 저장 폴더 주소" example="예: https://drive.google.com/drive/folders/글자" name="driveFolder" defaultValue={saved?.folder.startsWith("https://") ? saved.folder : undefined} use="drive" job={job.id} stamp={connection} autoComplete="off" spellCheck={false}><Source url={MY_DRIVE} of="구글 드라이브 저장 폴더 주소" /><Choose use="drive" into="driveFolder" title="구글 드라이브 폴더" job={job.id} /></CheckField>
        <div className={styles.connect}>
          <button type="button" onClick={connect}>구글 연결</button>
          {lent && lent.connection === "ok" && connection !== "ok" ? <p className={styles.ok}>저장하면 다른 백업의 연결을 같이 씀</p> : <p className={STATE[connection ?? "none"].tone}>{STATE[connection ?? "none"].text}</p>}
          {note && <p className={styles.example} role="status">{note}</p>}
        </div>
        <p className={styles.soft}>구글 클라우드에서 앱의 게시 상태가 &quot;테스트&quot;이면 연결이 7일 만에 끊깁니다. <a href={AUDIENCE} target="_blank" rel="noopener noreferrer">대상 화면</a>에서 &quot;앱 게시&quot;를 눌러 &quot;프로덕션&quot;으로 바꾼 뒤 구글 연결을 누르세요. 회사 계정의 &quot;내부&quot; 앱은 괜찮습니다.</p>
      </div>
      {/* Every kind has fields of its own; another one starts empty. */}
      {kind && <div className={styles.fields} key={kind}>
        <div className={styles.about}><p>{CLOUDS[kind]}란?</p><ul>{asks.about.map((line) => <li key={line}>{line}</li>)}</ul><Guide url={asks.guide} /></div>
        {asks.region && <label><Caption text={asks.region.text} example={asks.region.example} />{asks.region.list ? <Region list={asks.region.list} saved={kept?.region} /> : <input name="s3Region" defaultValue={kept?.region} autoComplete="off" spellCheck={false} />}</label>}
        <div className={styles.field}>
          <div className={styles.head}><label htmlFor="s3-access"><Caption text={asks.access} example={asks.example ?? ""} /></label>{!asks.secret && <Source url={asks.url} of={asks.access} word="앱 만드는 곳" />}</div>
          <input id="s3-access" name="s3AccessKey" defaultValue={kept?.accessKey} autoComplete="off" spellCheck={false} />
        </div>
        {asks.secret && <div className={styles.field}>
          <div className={styles.head}><label htmlFor="s3-secret"><Caption text={asks.secret} example={kept && job.drive?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : "저장한 뒤에는 다시 보이지 않음"} /></label><Source url={asks.url} of={asks.secret} word="키 만드는 곳" /></div>
          <input id="s3-secret" name="s3SecretKey" placeholder={kept && job.drive?.hasSecret ? "•".repeat(35) : undefined} className={styles.secret} autoComplete="off" spellCheck={false} />
        </div>}
        {asks.bucket && <CheckField text={asks.bucket} example="고르기를 누르면 만들어 둔 것이 나옴" name="s3Bucket" defaultValue={kept?.bucket} use="s3" job={job.id} autoComplete="off" spellCheck={false}><Choose use="s3" into="s3Bucket" title={asks.bucket} job={job.id} /></CheckField>}
        {(kind === "onedrive" || kind === "dropbox") ? <>
          <SignAt job={job} kind={kind} connection={connection} />
          <CheckField text="안에 만들 폴더" example="비워 두면 맨 위에 저장. 없으면 저절로 만듦" name="s3Prefix" defaultValue={kept ? kept.prefix : "backup"} use="s3" job={job.id} stamp={connection} autoComplete="off" spellCheck={false} />
        </> : <label><Caption text="안에 만들 폴더" example="비워 두면 맨 위에 저장. 없으면 저절로 만듦" /><input name="s3Prefix" defaultValue={kept?.prefix} autoComplete="off" spellCheck={false} /></label>}
      </div>}
      <div hidden={!drive && !kind}>
      <div className={styles.pair}>
        <label>올리는 방법
          <select name="upload" value={upload} onChange={(e) => { setChosen(e.target.value); onFiles(e.target.value === "files"); }}>
            {!only && <option value="whole">통으로 올리기 (.zip 파일 하나)</option>}
            {!only && drive && <option value="split">분할해서 올리기 (.zip 파일을 여러 개로 나눔)</option>}
            {(method === "copy" || only) && <option value="files">폴더 그대로 올리기 (압축도 묶기도 안 함)</option>}
          </select>
        </label>
        <div className={styles.about} aria-live="polite">
          <p>{WAYS[upload]}란?</p>
          <ul>{explain(type, method, upload, !!kind).map((line) => <li key={line}>{inCloud(line, cloud)}</li>)}</ul>
        </div>
        <label hidden={!split}><Caption text="압축 파일 하나당 최대 용량 (GB)" example="예: 10 → 10GB보다 크면 10GB씩 나눠 올림" /><input name="splitGb" type="number" min={1} max={5000} defaultValue={job.drive?.split ? job.drive.splitGb : 10} disabled={!split} /></label>
      </div>
      </div>
    </div>
  );
}
