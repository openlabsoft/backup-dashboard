import { useState } from "react";
import type { Job, JobView } from "@/lib/types";
import { placed, placesOf, titleOf } from "@/lib/places";
import { chained } from "@/lib/chain";
import { alsoOf, cloudName, packsTwice } from "@/lib/steps";
import { programDrill } from "@/lib/drill-kinds";
import Docked from "./Docked";
import { forPc, type On } from "./me";
import { Sign } from "./Icon";
import RestoreLinks from "./RestoreLinks";
import Popup from "./Popup";
import { tr } from "@/i18n";
import { placeAccount, tellsAccount, useAccounts } from "./accounts";
import { TYPE_NAME } from "./kinds";
import styles from "./Backups.module.css";

type Guide = { caution?: string; steps: string[]; alone?: string[]; command?: string; note?: string };

const RIGHTS = "실행 계정에 맞게 파일 소유자와 권한 설정";
const CHECK = "복원한 데이터와 접속 확인";
const TARGET = ["호환되는 버전의 빈 복원 대상 준비", "대상 서버 주소와 복원 권한이 있는 계정 확인"];

function gitea(job: Job): Guide {
  const dump = !job.method || job.method === "dump";
  const folders = alsoOf(job).length ? "원래 위치.txt에 따라 각 폴더의 내용을 원래 경로에 복사" : "백업 내용을 원래 Gitea 경로의 빈 폴더에 복사";
  return {
    steps: [
      dump || job.method === "zip" ? "백업 당시와 같은 버전의 Gitea 준비 후 임시 폴더에 압축 풀기" : "백업할 때와 같은 버전의 Gitea 준비",
      "Gitea 중지 (서비스, 도커 컨테이너 또는 직접 실행한 프로그램)",
      ...(dump ? [
        "app.ini는 시작할 때 쓰는 설정 경로로, custom이 있으면 CustomPath로",
        "app.ini 기준으로 data → APP_DATA_PATH, repos → [repository] ROOT",
        "SQLite 파일은 [database] PATH로, 없거나 외부 DB면 빈 DB에 SQL 복원",
      ] : [
        "원래 폴더는 별도 위치에 보관",
        folders,
        "app.ini에서 데이터와 저장소 경로, SQLite 파일 경로 확인",
      ]),
      "리눅스와 도커는 실행 계정에 맞게 파일 소유자와 권한 설정",
      "같은 방식으로 Gitea를 켠 뒤 로그인과 저장소 열기 확인",
    ],
    caution: dump ? "서버 중지 후 기존 데이터는 따로 보관하고 빈 경로에 복원" : undefined,
    note: dump ? "MySQL, PostgreSQL 등은 같은 시점의 전용 백업 우선, 없으면 gitea-db.sql" : undefined,
  };
}

function perforce(job: Job): Guide {
  const checkpoint = !job.method || job.method === "checkpoint";
  return {
    steps: [
      "백업할 때와 같은 버전의 퍼포스 서버 준비",
      ...(job.method === "zip" || packsTwice(job) ? ["빈 임시 폴더에 압축 풀기"] : []),
      "퍼포스 서버 중지 후 빈 P4ROOT 준비",
      checkpoint ? "files 폴더의 내용을 P4ROOT에 복사" : "백업 폴더의 내용을 P4ROOT에 복사",
      RIGHTS,
      ...(checkpoint ? ["서버 실행 계정으로 백업 폴더에서 아래 명령 실행"] : []),
      "퍼포스 서버를 켠 뒤 디포와 파일 확인",
    ],
    caution: "서버 중지 후 기존 데이터는 따로 보관하고 빈 경로에 복원",
    command: checkpoint ? 'p4d -r "<P4ROOT>" -z -jr checkpoint.gz' : undefined,
  };
}

const GUIDES: Record<string, Guide> = {
  oracle: {
    steps: [...TARGET, "대상 서버의 DATA_PUMP_DIR에 dump_*.dmp 파일 모두 복사", "대상 서비스에 연결해 impdp로 전체 가져오기", CHECK],
    command: "impdp USER@SERVICE full=y directory=DATA_PUMP_DIR dumpfile=dump_%U.dmp",
  },
  postgres: {
    steps: [...TARGET, "all.sql.gz의 압축 풀기", "대상 연결 정보로 아래 명령 실행", CHECK],
    command: "psql -h HOST -U USER -d postgres -f all.sql",
  },
  mssql: {
    steps: [...TARGET, "서버에서 읽을 수 있는 위치에 대상 .bak 파일 복사", "파일 경로가 다르면 WITH MOVE로 새 경로 지정", "대상 DB 이름과 실제 .bak 경로로 아래 SQL 실행", CHECK],
    command: "RESTORE DATABASE [<database>] FROM DISK = N'<backup-path>'",
    note: "시스템 DB는 원본과 같은 SQL Server 버전 필요",
  },
  mongodb: {
    steps: ["백업할 때와 같은 버전의 MongoDB를 빈 상태로 준비", "대상 서버 주소와 복원 권한이 있는 계정 확인", "all.archive.gz의 압축 풀기", "oplog가 포함된 전체 백업이면 --oplogReplay 추가", "대상 연결 정보로 아래 명령 실행", CHECK],
    command: 'mongorestore --uri="<uri>" --archive=all.archive',
  },
  mysql: {
    steps: ["같은 버전의 MySQL을 빈 상태로 준비", "대상 서버 주소와 복원 권한이 있는 계정 확인", "all.sql.gz의 압축 풀기", "대상 서버의 SQL 클라이언트에서 all.sql 불러오기", "서버 재시작 후 로그인 계정과 권한 확인", CHECK],
    command: "source all.sql",
  },
  mariadb: {
    steps: ["같은 버전의 MariaDB를 빈 상태로 준비", "대상 서버 주소와 복원 권한이 있는 계정 확인", "all.sql.gz의 압축 풀기", "대상 서버의 SQL 클라이언트에서 all.sql 불러오기", "서버 재시작 후 로그인 계정과 권한 확인", CHECK],
    command: "source all.sql",
  },
  redis: {
    steps: ["Redis 끄기", "기존 데이터는 별도 위치에 보관", "dump.rdb.gz를 풀어 dir과 dbfilename 설정에 맞게 배치", RIGHTS, "기존 AOF를 따로 보관하고 AOF를 끈 상태로 Redis 시작", "데이터 확인 후 AOF 사용 시 CONFIG SET appendonly yes 실행과 설정 저장"],
  },
  sqlite: {
    steps: ["그 파일을 쓰는 프로그램 끄기", "기존 DB 파일과 해당 -wal, -shm 파일을 함께 별도 보관", "백업의 파일을 원래 위치에 넣기", RIGHTS, "프로그램 켜기", CHECK],
  },
  elasticsearch: {
    steps: [...TARGET, "path.repo 아래 빈 restore 폴더에 snapshot 압축 풀기", "같은 이름의 열린 인덱스가 없는지 확인", "대상 인덱스 이름으로 아래 API 요청을 순서대로 실행", CHECK],
    command: 'PUT _snapshot/restore\n{ "type": "fs", "settings": { "location": "restore" } }\n\nPOST _snapshot/restore/all/_restore\n{ "indices": "<indices>" }',
  },
  cassandra: {
    steps: [...TARGET, "data.tar.gz를 빈 임시 폴더에 풀기", "원본과 같은 키스페이스와 테이블 구조 준비", "테이블별로 스냅샷의 SSTable 파일을 키스페이스/테이블 폴더에 복사", "sstableloader로 각 테이블 폴더를 대상 클러스터에 불러오기", CHECK],
  },
  docker: {
    steps: ["도커를 실행할 환경에서 백업 폴더 열기", "restore.txt에서 새 컨테이너와 볼륨 이름, 폴더 경로 확인", "restored가 없으면 명령에 새 볼륨 이름과 경로 지정", "같은 포트를 쓰는 기존 컨테이너 중지", "restore.txt 명령을 순서대로 실행 (윈도우는 동봉된 restore.cmd도 가능)", "새 컨테이너의 동작과 연결된 데이터 확인", "원래 이름이 필요하면 restore.txt 끝의 docker rename 두 줄 실행"],
  },
  jenkins: {
    steps: ["백업할 때와 같은 버전의 젠킨스 준비", "젠킨스 중지 후 빈 JENKINS_HOME 준비", "jenkins-home 압축을 풀어 config.xml이 JENKINS_HOME 바로 아래에 오도록 배치", RIGHTS, "젠킨스를 켠 뒤 로그인과 작업 목록 확인"],
  },
  "svn hotcopy": { steps: ["SVN 서버 끄기", "백업의 저장소 폴더를 원래 위치로 복사", "SVN 서버 켜기"] },
  "svn sync": { steps: ["SVN 서버 끄기", "\"동기화\" 폴더에 있는 저장소 폴더를 원래 위치로 복사", "SVN 서버 켜기"] },
  "svn dump": {
    steps: ["덤프 파일(.svndump.gz)의 압축 풀기", "명령 프롬프트에서 아래 명령을 차례로 실행", "이름.settings 폴더의 conf와 hooks를 새 저장소에 넣기"],
    command: "svnadmin create 새저장소\nsvnadmin load 새저장소 < 이름.svndump",
  },
  teamcity: {
    steps: ["같은 버전이거나 더 새로운 팀시티 설치. 켜지 않은 상태", "빈 데이터 폴더와 빈 데이터베이스 준비", "팀시티 프로그램의 bin 폴더에서 아래 명령 실행. 다른 데이터베이스를 쓰면 뒤에 -T database.properties 위치 추가", "artifacts 파일이 있으면 압축을 풀어 데이터 폴더의 system 폴더 안에 artifacts로 넣기", "팀시티 켜기"],
    command: 'maintainDB restore -A "새 데이터 폴더" -F "백업 폴더\\teamcity.zip"',
  },
  forgejo: { steps: ["Forgejo 끄기", "압축 파일 풀기", "data, repos, app.ini를 원래 위치에 넣기", "Forgejo 켜기"] },
  gitlab: {
    steps: ["백업할 때와 똑같은 버전, 같은 종류(CE/EE)의 GitLab 준비", "etc-gitlab.tar 안의 gitlab-secrets.json과 gitlab.rb를 서버의 /etc/gitlab에 넣기", "이름이 _gitlab_backup.tar로 끝나는 파일을 서버의 백업 폴더에 넣기", "서버에서 아래 명령 실행"],
    command: "gitlab-backup restore",
    note: "버전이 다르면 복구 불가",
  },
};

function guideFor(job: Job & On): Guide {
  if (job.type === "gitea") return gitea(job);
  if (job.type === "perforce") return perforce(job);
  if (chained(job)) return {
    steps: ["빈 임시 폴더에 압축 풀기", "필요한 파일과 폴더 선택", "기존 파일은 별도 위치에 보관", "폴더 구조를 유지해 원래 위치로 복사"],
    alone: ["필요한 백업 zip을 모두 한 폴더에 모으기. 나눈 파일(.001)은 먼저 하나로 연결", "되살릴 날짜의 zip에서 _backup-dashboard 폴더 꺼내기", "꺼낸 폴더에서 아래 명령 실행. 지운 파일까지 그날 그대로 복원"],
    command: forPc('powershell -ExecutionPolicy Bypass -File restore.ps1 -Backups "백업 폴더" -To "빈 폴더"', 'python3 restore.py "백업 폴더" "빈 폴더"', job),
    note: "이름에 .changed가 없는 zip은 전체 백업이라 그대로 압축 풀기",
  };
  if (job.type === "folder") return {
    steps: [job.method === "zip" ? "빈 임시 폴더에 압축 풀기" : "백업의 파일과 폴더 구조 확인", "필요한 파일과 폴더 선택", "기존 파일은 별도 위치에 보관", "폴더 구조를 유지해 원래 위치로 복사", "복사한 파일의 내용과 접근 권한 확인"],
  };
  if (job.type === "svn") return GUIDES[`svn ${job.method ?? "hotcopy"}`];
  return GUIDES[job.type];
}

function source(job: Job) {
  if (chained(job)) return "되살릴 날짜의 알을 눌러 내려받기. 앞의 백업과 합친 온전한 zip으로 받음";
  if (job.method === "sync") return job.drive ? "마지막 동기화가 성공한 폴더를 받아 압축된 경우 풀기" : "저장 위치에서 마지막 동기화가 성공한 폴더 가져오기";
  if (job.drive?.files) return "저장 위치에서 해당 날짜의 폴더를 받아 압축된 경우 풀기";
  if (job.drive?.split && !job.drive.files) return "저장 위치에서 해당 날짜의 분할 파일을 모두 받아 번호순으로 연결";
  return "저장 위치에서 되살릴 날짜의 백업 가져오기";
}

// The selected location determines the packaging, independently of the server OS.
export default function Restore({ job: whole, onClose }: { job: Job & On; onClose: () => void }) {
  const places = placesOf(whole);
  const [from, setFrom] = useState(places[0].id);
  const job = placed(whole, from);
  const mailAt = useAccounts([whole.pc ?? ""]);
  const guide = guideFor(job);
  const { lock } = whole as JobView, locked = !!job.drive && !job.drive.files && (lock?.on || lock?.has); // also once it is off: what went up before still has it
  const steps = [source(job), ...(job.type === "svn" && packsTwice(job) ? ["빈 임시 폴더에 압축 풀기"] : []), ...guide.steps];
  return (
    <Popup title={`${TYPE_NAME[job.type]} 백업 복원 방법`} sign="restore" onClose={onClose}>
      {places.length > 1 && <select className={styles.from} value={from} aria-label="저장 위치" onChange={(e) => setFrom(e.target.value)}>{places.map(({ id, dest, drive }) => <option key={id} value={id}>{[`${titleOf(job, id)}: ${drive ? cloudName(drive) : dest}`, tellsAccount(drive) && tr(mailAt(whole.pc ?? "", placeAccount(whole.id, id)))].filter(Boolean).join("\u2002")}</option>)}</select>}
      {programDrill(whole) && <p className={styles.docked}><Docked type={whole.type} /><span>"복원 테스트" 탭에서 도커로 바로 복원해 볼 수 있음</span></p>}
      {guide.caution && <p>{guide.caution}</p>}
      {(job.type === "svn" || job.type === "forgejo" || job.type === "gitlab") && <p>원래 폴더는 지우지 말고 이름만 변경. 잘못돼도 되돌릴 수 있음</p>}
      {locked && <section className={styles.unlock}>
        <h3><Sign of="lock" />암호 건 백업(.zip.age) 풀기</h3>
        <p>이 대시보드에서 내려받은 파일은 이미 풀려 있음. 대시보드가 없으면 아래 순서대로</p>
        <ol>
          <li><a href="https://github.com/FiloSottile/age/releases" target="_blank" rel="noopener noreferrer">age 프로그램 내려받기</a></li>
          {job.drive!.split && <li>분할 파일은 번호순으로 하나로 연결</li>}
          <li>아래 명령을 실행하고 백업할 때의 암호 입력</li>
        </ol>
        <pre className={styles.command}>age -d -o backup.zip backup.zip.age</pre>
      </section>}
      <ol className={styles.steps}>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
      {guide.alone && <><p><b>대시보드 없이 복원</b></p><ol className={styles.steps}>{guide.alone.map((step) => <li key={step}>{step}</li>)}</ol></>}
      {guide.command && <pre className={styles.command}>{forPc(guide.command, guide.command.replaceAll("\\", "/"), job)}</pre>}
      {guide.note && <p className={styles.soft}>{guide.note}</p>}
      <p className={styles.soft}>클로드나 코덱스에 이 순서를 보여 주면 함께 복구 가능</p>
      <RestoreLinks job={whole} />
    </Popup>
  );
}
