import type { Job } from "@/lib/types";
import styles from "./Backups.module.css";
import { cloudName, signsIn } from "@/lib/steps";
import { forPc, me } from "./me";
import Popup from "./Popup";
import { TYPE_NAME } from "./JobForm";

type Guide = { steps: string[]; command?: string; note?: string; url?: string };

const LONG = "윈도우 탐색기로 풀면 전체 경로가 260자를 넘는 파일이 빠질 수 있습니다. 긴 경로를 지원하는 압축 프로그램(예: 반디집)을 쓰세요.";

// The same as in docs/manual.ko.md, in steps.
const GUIDES: Record<string, Guide> = {
  "folder copy": { steps: ["저장 위치에서 되살릴 날짜의 폴더를 엽니다.", "안의 내용을 원래 폴더로 복사합니다. 파일 하나만 꺼내도 됩니다."] },
  "folder sync": { steps: ["저장 위치에서 \"동기화\" 폴더를 엽니다. 원본에서 지운 파일은 \"지운 파일\" 폴더의 날짜 폴더에 있습니다.", "필요한 내용을 원래 폴더로 복사합니다. 파일 하나만 꺼내도 됩니다."] },
  "folder zip": { steps: ["저장 위치에서 되살릴 날짜의 압축 파일을 고릅니다.", "압축을 원래 폴더에 풉니다."], note: LONG },
  "perforce checkpoint": {
    steps: ["퍼포스 서비스를 끕니다.", "빈 서버 데이터 폴더를 새로 만들고, 백업의 files 폴더 안에 있는 내용을 복사합니다.", "관리자 PowerShell에서 아래 명령을 실행합니다.", "퍼포스 서비스를 켭니다."],
    command: '& "p4d.exe 위치" -r "서버 데이터 폴더" -z -jr "백업 폴더\\checkpoint.gz"',
  },
  "perforce copy": { steps: ["퍼포스 서비스를 끕니다.", "빈 서버 데이터 폴더를 새로 만들고, 백업 날짜 폴더의 내용을 그대로 복사합니다.", "퍼포스 서비스를 켭니다."], note: "백업할 때와 같은 버전의 퍼포스 서버를 쓰세요." },
  "perforce sync": { steps: ["퍼포스 서비스를 끕니다.", "빈 서버 데이터 폴더를 새로 만들고, \"동기화\" 폴더의 내용을 그대로 복사합니다.", "퍼포스 서비스를 켭니다."], note: "마지막 백업이 성공했을 때만 쓰세요. 백업할 때와 같은 버전의 퍼포스 서버를 쓰세요." },
  "gitea sync": { steps: ["Gitea 서비스를 끕니다.", "빈 Gitea 폴더를 새로 만들고, \"동기화\" 폴더의 내용을 그대로 복사합니다.", "Gitea 서비스를 켭니다."], note: "마지막 백업이 성공했을 때만 쓰세요. 원래와 같은 위치에 넣고, 백업할 때와 같은 버전의 Gitea를 쓰세요." },
  "gitea copy": { steps: ["Gitea 서비스를 끕니다.", "빈 Gitea 폴더를 새로 만들고, 백업 날짜 폴더의 내용을 그대로 복사합니다.", "Gitea 서비스를 켭니다."], note: "원래와 같은 위치에 넣고, 백업할 때와 같은 버전의 Gitea를 쓰세요." },
  "gitea zip": { steps: ["Gitea 서비스를 끕니다.", "빈 Gitea 폴더를 새로 만들고 압축을 풉니다.", "Gitea 서비스를 켭니다."], note: `원래와 같은 위치에 넣고, 백업할 때와 같은 버전의 Gitea를 쓰세요. ${LONG}` },
  "perforce zip": { steps: ["퍼포스 서비스를 끕니다.", "빈 서버 데이터 폴더를 새로 만들고 압축을 풉니다.", "퍼포스 서비스를 켭니다."], note: `백업할 때와 같은 버전의 퍼포스 서버를 쓰세요. ${LONG}` },
  "svn hotcopy": { steps: ["SVN 서버를 끕니다.", "백업의 저장소 폴더를 원래 위치로 복사합니다.", "SVN 서버를 켭니다."] },
  "svn sync": { steps: ["SVN 서버를 끕니다.", "\"동기화\" 폴더에 있는 저장소 폴더를 원래 위치로 복사합니다.", "SVN 서버를 켭니다."] },
  "svn dump": {
    steps: ["덤프 파일(.svndump.gz)의 압축을 풉니다.", "명령 프롬프트에서 아래 명령을 차례로 실행합니다.", "이름.settings 폴더의 conf와 hooks를 새 저장소에 넣습니다."],
    command: "svnadmin create 새저장소\nsvnadmin load 새저장소 < 이름.svndump",
  },
  "gitea dump": {
    steps: ["Gitea 서비스를 끕니다.", "압축 파일을 풉니다.", "data의 내용은 데이터 폴더에, repos의 내용은 저장소 폴더에 넣습니다.", "app.ini와 custom을 원래 위치에 넣습니다.", "Gitea 서비스를 켭니다."],
    url: "https://docs.gitea.com/administration/backup-and-restore",
  },
  forgejo: { steps: ["Forgejo를 끕니다.", "압축 파일을 풉니다.", "data, repos, app.ini를 원래 위치에 넣습니다.", "Forgejo를 켭니다."], url: "https://forgejo.org/docs/latest/admin/setup/backup/" },
  gitlab: {
    steps: ["백업할 때와 똑같은 버전, 같은 종류(CE/EE)의 GitLab을 준비합니다.", "etc-gitlab.tar 안의 gitlab-secrets.json과 gitlab.rb를 서버의 /etc/gitlab에 넣습니다.", "이름이 _gitlab_backup.tar로 끝나는 파일을 서버의 백업 폴더에 넣습니다.", "서버에서 아래 명령을 실행합니다."],
    command: "gitlab-backup restore",
    note: "버전이 다르면 되살릴 수 없습니다.",
  },
};

const unix = (command: string) => command.replace("& \"p4d.exe 위치\"", "sudo -u perforce \"p4d 위치\"").replaceAll("\\", "/");

// Nothing is restored from the page: that could overwrite a server that is in use. It only tells how.
export default function Restore({ job, onClose }: { job: Job; onClose: () => void }) {
  const first = { folder: "copy", perforce: "checkpoint", svn: "hotcopy", gitea: "dump" }[job.type as string];
  const guide = GUIDES[first ? `${job.type} ${job.method ?? first}` : job.type];
  const cloud = cloudName(job.drive);
  const get = job.drive?.s3
    ? [`${cloud}의 "${job.drive.folder}"에서 되살릴 백업을 고릅니다. 점으로 시작하는 ".backup-dashboard" 폴더의 파일은 어느 백업이 다 올라갔는지 적어 둔 것이니 지우지 마세요.`,
      job.drive.files && signsIn(job.drive.s3) ? "그 폴더를 내려받습니다. 압축 파일로 받아지니 풀어 주세요. 비어 있던 폴더가 빠질 수 있습니다. 아래에서 말하는 백업은 이렇게 받은 폴더입니다." : job.drive.files ? "폴더를 통째로 내려받습니다. 파일이 많으면 Cyberduck이나 S3 Browser 같은 프로그램이 편리합니다. 빈 폴더도 만들어 주는 프로그램이어야 합니다. 아래에서 말하는 백업은 이렇게 받은 폴더입니다." : "그 파일을 내려받습니다."]
    : job.drive?.files
    ? ["구글 드라이브의 저장 폴더에서 되살릴 백업 폴더를 고릅니다. 이름 앞에 \"(올리는 중)\"이 붙은 것은 아직 다 올라가지 않은 것입니다.", "그 폴더를 내려받습니다. 드라이브가 압축 파일로, 크면 여러 개로 나눠 주니 모두 같은 곳에 풉니다. 아래에서 말하는 백업은 이렇게 받은 폴더입니다."]
    : job.drive?.split ? ["구글 드라이브에서 번호가 붙은 파일(.001, .002 …)을 모두 한 폴더에 내려받습니다.", "명령 프롬프트에서 copy /b 이름.zip.001+이름.zip.002 이름.zip 처럼 번호 순서대로 모두 이어 붙입니다."]
    : job.drive ? ["구글 드라이브의 저장 폴더에서 되살릴 날짜의 파일을 내려받습니다."] : [];
  // A folder that went up as one file has to be unpacked first.
  const packed = job.drive && !job.drive.files && job.method === "copy" ? ["받은 파일의 압축을 풉니다."] : [];
  const drives = job.drive ? guide.steps.filter((s) => !/^저장 위치에서 되살릴 날짜의/.test(s)).map((s) => s.replace("저장 위치에서 \"동기화\" 폴더를 엽니다. 원본에서 지운 파일은 \"지운 파일\" 폴더의 날짜 폴더에 있습니다.", job.drive!.s3 ? "원본에서 지운 파일은 옆에 있는 이름이 \"지운 파일\"로 끝나는 폴더에 날짜별로 있습니다." : "원본에서 지운 파일은 30일 안이면 드라이브 휴지통에서 꺼낼 수 있습니다.").replace(/"동기화" 폴더|백업 날짜 폴더/, "받은 폴더")) : guide.steps;
  const steps = [...get, ...packed, ...drives].map((s) => forPc(s, s.replace("관리자 PowerShell에서", "터미널에서").replace("명령 프롬프트에서 copy /b 이름.zip.001+이름.zip.002 이름.zip 처럼 번호 순서대로 모두 이어 붙입니다.", "터미널에서 cat 이름.zip.0* > 이름.zip 으로 모두 이어 붙입니다.").replace("명령 프롬프트에서", "터미널에서")));
  return (
    <Popup title={`${TYPE_NAME[job.type]} 백업 되살리는 방법`} sign="restore" onClose={onClose}>
      <p className={styles.hint}>먼저 원래 폴더의 이름을 바꿔 두세요. 지우지 않으면 잘못돼도 돌아갈 수 있습니다.</p>
      <ol className={styles.steps}>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
      {guide.command && <pre className={styles.command}>{forPc(guide.command, unix(guide.command))}</pre>}
      {me.system !== "windows" && first && <p className={styles.soft}>되살린 폴더의 주인을 서버가 쓰는 계정으로 바꾸세요. 예: sudo chown -R git:git 폴더</p>}
      {guide.note && <p className={styles.soft}>{forPc(guide.note, guide.note.replace(LONG, ""))}</p>}
      {guide.url && <p className={styles.soft}>자세한 순서: <a href={guide.url} target="_blank" rel="noopener noreferrer">{guide.url}</a></p>}
      <p className={styles.soft}>클로드나 코덱스에게 이 순서를 보여 주고 함께 하면 편리하게 되살릴 수 있습니다.</p>
    </Popup>
  );
}
