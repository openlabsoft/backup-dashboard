import { useState } from "react";
import type { Job } from "@/lib/types";
import { placed, placesOf } from "@/lib/places";
import styles from "./Backups.module.css";
import { alsoOf, cloudName, signsIn } from "@/lib/steps";
import { forPc, type On, systemOf } from "./me";
import Popup from "./Popup";
import { TYPE_NAME } from "./kinds";

type Guide = { steps: string[]; command?: string; note?: string; url?: string };

const LONG = "윈도우 탐색기로 풀면 전체 경로가 260자를 넘는 파일이 빠질 수 있음. 긴 경로를 지원하는 압축 프로그램(예: 반디집) 필요";

// The same as in docs/manual.ko.md, in steps.
const GUIDES: Record<string, Guide> = {
  "folder copy": { steps: ["저장 위치에서 되살릴 날짜의 폴더 열기", "안의 내용을 원래 폴더로 복사. 파일 하나만 꺼내는 것도 가능"] },
  "folder sync": { steps: ["저장 위치에서 \"동기화\" 폴더 열기. 원본에서 지운 파일은 \"지운 파일\" 폴더의 날짜 폴더에 있음", "필요한 내용을 원래 폴더로 복사. 파일 하나만 꺼내는 것도 가능"] },
  "folder zip": { steps: ["저장 위치에서 되살릴 날짜의 압축 파일 선택", "원래 폴더에 압축 풀기"], note: LONG },
  "perforce checkpoint": {
    steps: ["퍼포스 서비스 끄기", "빈 서버 데이터 폴더를 새로 만들고, 백업의 files 폴더 안에 있는 내용 복사", "관리자 PowerShell에서 아래 명령 실행", "퍼포스 서비스 켜기"],
    command: '& "p4d.exe 위치" -r "서버 데이터 폴더" -z -jr "백업 폴더\\checkpoint.gz"',
  },
  "perforce copy": { steps: ["퍼포스 서비스 끄기", "빈 서버 데이터 폴더를 새로 만들고, 백업 날짜 폴더의 내용을 그대로 복사", "퍼포스 서비스 켜기"], note: "백업할 때와 같은 버전의 퍼포스 서버 필요" },
  "perforce sync": { steps: ["퍼포스 서비스 끄기", "빈 서버 데이터 폴더를 새로 만들고, \"동기화\" 폴더의 내용을 그대로 복사", "퍼포스 서비스 켜기"], note: "마지막 백업이 성공했을 때만 가능. 백업할 때와 같은 버전의 퍼포스 서버 필요" },
  "gitea sync": { steps: ["Gitea 서비스 끄기", "빈 Gitea 폴더를 새로 만들고, \"동기화\" 폴더의 내용을 그대로 복사", "Gitea 서비스 켜기"], note: "마지막 백업이 성공했을 때만 가능. 원래와 같은 위치, 백업할 때와 같은 버전의 Gitea 필요" },
  "gitea copy": { steps: ["Gitea 서비스 끄기", "빈 Gitea 폴더를 새로 만들고, 백업 날짜 폴더의 내용을 그대로 복사", "Gitea 서비스 켜기"], note: "원래와 같은 위치, 백업할 때와 같은 버전의 Gitea 필요" },
  "gitea zip": { steps: ["Gitea 서비스 끄기", "빈 Gitea 폴더를 새로 만들고 압축 풀기", "Gitea 서비스 켜기"], note: `원래와 같은 위치, 백업할 때와 같은 버전의 Gitea 필요. ${LONG}` },
  "perforce zip": { steps: ["퍼포스 서비스 끄기", "빈 서버 데이터 폴더를 새로 만들고 압축 풀기", "퍼포스 서비스 켜기"], note: `백업할 때와 같은 버전의 퍼포스 서버 필요. ${LONG}` },
  "svn hotcopy": { steps: ["SVN 서버 끄기", "백업의 저장소 폴더를 원래 위치로 복사", "SVN 서버 켜기"] },
  "svn sync": { steps: ["SVN 서버 끄기", "\"동기화\" 폴더에 있는 저장소 폴더를 원래 위치로 복사", "SVN 서버 켜기"] },
  "svn dump": {
    steps: ["덤프 파일(.svndump.gz)의 압축 풀기", "명령 프롬프트에서 아래 명령을 차례로 실행", "이름.settings 폴더의 conf와 hooks를 새 저장소에 넣기"],
    command: "svnadmin create 새저장소\nsvnadmin load 새저장소 < 이름.svndump",
  },
  "gitea dump": {
    steps: ["Gitea 서비스 끄기", "압축 파일 풀기", "data의 내용은 데이터 폴더에, repos의 내용은 저장소 폴더에 넣기", "app.ini와 custom을 원래 위치에 넣기", "Gitea 서비스 켜기"],
    url: "https://docs.gitea.com/administration/backup-and-restore",
  },
  forgejo: { steps: ["Forgejo 끄기", "압축 파일 풀기", "data, repos, app.ini를 원래 위치에 넣기", "Forgejo 켜기"], url: "https://forgejo.org/docs/latest/admin/setup/backup/" },
  gitlab: {
    steps: ["백업할 때와 똑같은 버전, 같은 종류(CE/EE)의 GitLab 준비", "etc-gitlab.tar 안의 gitlab-secrets.json과 gitlab.rb를 서버의 /etc/gitlab에 넣기", "이름이 _gitlab_backup.tar로 끝나는 파일을 서버의 백업 폴더에 넣기", "서버에서 아래 명령 실행"],
    command: "gitlab-backup restore",
    note: "버전이 다르면 복구 불가",
  },
};

const JOIN = "명령 프롬프트에서 copy /b 이름.zip.001+이름.zip.002 이름.zip 처럼 번호 순서대로 모두 이어 붙이기";
const unix = (command: string) => command.replace("& \"p4d.exe 위치\"", "sudo -u perforce \"p4d 위치\"").replaceAll("\\", "/");

// Nothing is restored from the page: that could overwrite a server that is in use. It only tells how.
export default function Restore({ job: whole, onClose }: { job: Job & On; onClose: () => void }) {
  const places = placesOf(whole);
  const [from, setFrom] = useState(places[0].id); // which of several places it is brought back from
  const job = placed(whole, from);
  const first = { folder: "copy", perforce: "checkpoint", svn: "hotcopy", gitea: "dump" }[job.type as string];
  const usual = GUIDES[first ? `${job.type} ${job.method ?? first}` : job.type];
  // With folders added, each one is a folder of its own in there.
  const guide: Guide = alsoOf(job).length ? { ...usual, steps: ["Gitea 서비스 끄기", ...(job.method === "zip" ? ["새 폴더에 압축 풀기"] : job.method === "sync" ? ["저장 위치에서 \"동기화\" 폴더 열기"] : ["저장 위치에서 되살릴 날짜의 폴더 열기"]), "안의 \"원래 위치.txt\"에 적힌 대로, 폴더마다 원래 위치에 빈 폴더를 새로 만들고 내용을 그대로 복사", "Gitea 서비스 켜기"] } : usual;
  const cloud = cloudName(job.drive);
  const get = job.drive?.s3
    ? [`${cloud}의 "${job.drive.folder}"에서 되살릴 백업 선택. 점으로 시작하는 ".backup-dashboard" 폴더는 어느 백업이 다 올라갔는지 기록한 것으로, 삭제 금지`,
      job.drive.files && signsIn(job.drive.s3) ? "그 폴더 내려받기. 압축 파일로 받아지므로 압축 풀기 필요. 비어 있던 폴더는 빠질 수 있음. 아래의 백업은 이렇게 받은 폴더" : job.drive.files ? "폴더를 통째로 내려받기. 파일이 많으면 Cyberduck이나 S3 Browser 같은 프로그램이 편리. 빈 폴더도 만들어 주는 프로그램 필요. 아래의 백업은 이렇게 받은 폴더" : job.drive.split ? "번호가 붙은 파일(.001, .002 …)이면 모두 한 폴더에 내려받기" : "그 파일 내려받기", ...(job.drive.split && !job.drive.files ? [JOIN] : [])]
    : job.drive?.files
    ? ["구글 드라이브의 저장 폴더에서 되살릴 백업 폴더 선택. 이름 앞에 \"(올리는 중)\"이 붙은 것은 다 올라가지 않은 백업", "그 폴더 내려받기. 드라이브가 압축 파일로, 크면 여러 개로 나눠 주므로 모두 같은 곳에 풀기. 아래의 백업은 이렇게 받은 폴더"]
    : job.drive?.split ? ["구글 드라이브에서 번호가 붙은 파일(.001, .002 …)을 모두 한 폴더에 내려받기", JOIN]
    : job.drive ? ["구글 드라이브의 저장 폴더에서 되살릴 날짜의 파일 내려받기"] : [];
  // A folder that went up as one file has to be unpacked first.
  const packed = job.drive && !job.drive.files && (job.method === "copy" || job.type === "svn" || (job.type === "perforce" && (job.method ?? "checkpoint") === "checkpoint")) ? ["받은 파일의 압축 풀기"] : [];
  const drives = job.drive ? guide.steps.filter((s) => !/^저장 위치에서 되살릴 날짜의/.test(s)).map((s) => s.replace("저장 위치에서 \"동기화\" 폴더 열기. 원본에서 지운 파일은 \"지운 파일\" 폴더의 날짜 폴더에 있음", job.drive!.s3 ? "원본에서 지운 파일은 옆에 있는 이름이 \"지운 파일\"로 끝나는 폴더에 날짜별로 있음" : "원본에서 지운 파일은 30일 안이면 드라이브 휴지통에서 복구 가능").replace(/"동기화" 폴더|백업 날짜 폴더/, "받은 폴더")) : guide.steps;
  const steps = [...get, ...packed, ...drives].map((s) => forPc(s, s.replace("관리자 PowerShell에서", "터미널에서").replace(JOIN, "터미널에서 cat 이름.zip.0* > 이름.zip 으로 모두 이어 붙이기").replace("명령 프롬프트에서", "터미널에서"), job));
  return (
    <Popup title={`${TYPE_NAME[job.type]} 백업 되살리는 방법`} sign="restore" onClose={onClose}>
      {places.length > 1 && <select className={styles.from} value={from} aria-label="저장 위치" onChange={(e) => setFrom(e.target.value)}>{places.map(({ id, dest, drive }, i) => <option key={id} value={id}>{`저장 위치 ${i + 1}: ${drive ? cloudName(drive) : dest}`}</option>)}</select>}
      <p>원래 폴더는 지우지 말고 이름만 변경. 잘못돼도 되돌릴 수 있음</p>
      <ol className={styles.steps}>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
      {guide.command && <pre className={styles.command}>{forPc(guide.command, unix(guide.command), job)}</pre>}
      {systemOf(job) !== "windows" && first && <p className={styles.soft}>되살린 폴더의 주인을 서버가 쓰는 계정으로 변경. 예: sudo chown -R git:git 폴더</p>}
      {guide.note && <p className={styles.soft}>{forPc(guide.note, guide.note.replace(LONG, ""), job)}</p>}
      {guide.url && <p className={styles.soft}>자세한 순서: <a href={guide.url} target="_blank" rel="noopener noreferrer">{guide.url}</a></p>}
      <p className={styles.soft}>클로드나 코덱스에 이 순서를 보여 주면 함께 복구 가능</p>
    </Popup>
  );
}
