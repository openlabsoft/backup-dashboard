import { useState } from "react";
import type { Job } from "@/lib/types";
import { placed, placesOf, titleOf } from "@/lib/places";
import { fromDisk, isHeld } from "@/lib/held";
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
  oracle: {
    steps: ["같은 버전이거나 더 새로운 오라클 준비", "백업의 dump_01.dmp 같은 파일을 모두 서버의 덤프 폴더(DATA_PUMP_DIR)에 넣기", "오라클 계정에서 아래 명령 실행. 이미 있는 테이블은 건너뜀. 계정 하나만 되살릴 때는 full=y 대신 schemas=계정이름"],
    command: 'export ORACLE_PDB_SID=데이터베이스이름\nimpdp \\"/ as sysdba\\" full=y directory=DATA_PUMP_DIR dumpfile=dump_%U.dmp',
    note: "덤프 폴더 위치: select directory_path from dba_directories where directory_name = 'DATA_PUMP_DIR'",
    url: "https://docs.oracle.com/en/database/oracle/oracle-database/23/sutil/oracle-data-pump-import-utility.html",
  },
  postgres: { steps: ["같은 버전이거나 더 새로운 PostgreSQL을 빈 상태로 준비", "all.sql.gz의 압축 풀기", "아래 명령 실행"], command: "psql -U postgres -d postgres -f all.sql", url: "https://www.postgresql.org/docs/current/app-pg-dumpall.html" },
  mssql: {
    steps: ["같은 버전이거나 더 새로운 MS SQL 준비", "되살릴 데이터베이스의 .bak 파일을 서버가 읽을 수 있는 폴더에 넣기", "SSMS나 sqlcmd에서 아래 명령 실행. 파일 위치가 달라졌으면 WITH MOVE 필요"],
    command: "RESTORE DATABASE [이름] FROM DISK = N'서버의 폴더\\이름.bak'",
    note: "master에는 로그인 계정, msdb에는 예약 작업이 들어 있음. 이 둘은 백업할 때와 똑같은 버전에서만 복구 가능",
    url: "https://learn.microsoft.com/sql/t-sql/statements/restore-statements-transact-sql",
  },
  mongodb: { steps: ["백업할 때와 같은 버전의 MongoDB를 빈 상태로 준비", "all.archive.gz의 압축 풀기", "아래 명령 실행. 복제 세트에서 만든 백업이면 뒤에 --oplogReplay 추가"], command: "mongorestore --archive=all.archive", url: "https://www.mongodb.com/docs/database-tools/mongorestore/" },
  mysql: { steps: ["같은 버전의 MySQL을 빈 상태로 준비", "all.sql.gz의 압축 풀기", "명령 프롬프트에서 아래 명령 실행", "MySQL 다시 시작. 백업할 때의 계정과 비밀번호로 바뀜"], command: "mysql -u root -p < all.sql", url: "https://dev.mysql.com/doc/refman/8.4/en/reloading-sql-format-dumps.html" },
  mariadb: { steps: ["같은 버전의 MariaDB를 빈 상태로 준비", "all.sql.gz의 압축 풀기", "명령 프롬프트에서 아래 명령 실행", "MariaDB 다시 시작. 백업할 때의 계정과 비밀번호로 바뀜"], command: "mariadb -u root -p < all.sql", url: "https://mariadb.com/kb/en/restoring-data-from-dump-files/" },
  redis: { steps: ["Redis 끄기", "dump.rdb.gz의 압축을 풀어 Redis 데이터 폴더의 dump.rdb와 교체", "AOF를 쓰면 redis.conf에서 appendonly를 no로 바꾸고 켠 뒤, CONFIG SET appendonly yes 실행", "Redis 켜기"], url: "https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/" },
  sqlite: { steps: ["그 파일을 쓰는 프로그램 끄기", "원래 파일 옆에 이름이 -wal, -shm으로 끝나는 파일이 있으면 함께 옮겨 두기", "백업의 파일을 원래 위치에 넣기", "프로그램 켜기"] },
  elasticsearch: {
    steps: ["같은 버전이거나 한 단계 새로운 Elasticsearch 준비", "path.repo 폴더 안에 restore 폴더를 만들고 snapshot 파일의 압축 풀기", "Kibana의 Dev Tools에서 아래 명령을 차례로 실행"],
    command: 'PUT _snapshot/restore\n{ "type": "fs", "settings": { "location": "restore" } }\n\nPOST _snapshot/restore/all/_restore\n{ "indices": "되살릴 인덱스 이름" }',
    note: "이미 같은 이름의 인덱스가 있으면 먼저 닫거나 삭제 필요",
    url: "https://www.elastic.co/docs/deploy-manage/tools/snapshot-and-restore/restore-snapshot",
  },
  cassandra: {
    steps: ["백업할 때와 같은 버전의 Cassandra를 빈 상태로 준비하고 끄기", "data.tar.gz의 압축을 빈 데이터 폴더(예: /var/lib/cassandra/data)에 풀기", "그 폴더에서 아래 명령을 실행해 snapshots 폴더의 파일을 한 단계씩 위로 옮기기", "폴더의 주인을 cassandra로 바꾸고 Cassandra 켜기"],
    command: "find . -type d -path '*/snapshots/*' -prune -exec sh -c 'for d; do mv \"$d\"/* \"$d/../..\"; done' sh {} +\nfind . -depth -name snapshots -exec rm -r {} +\nchown -R cassandra:cassandra .",
    url: "https://cassandra.apache.org/doc/latest/cassandra/managing/operating/backups.html",
  },
  docker: {
    steps: ["백업 폴더에서 명령 프롬프트나 터미널 열기", "원래 컨테이너가 켜져 있고 같은 포트를 쓰면 끄기. 예: docker stop 이름", "윈도우에서는 .\\restore.cmd 실행, 리눅스와 맥에서는 restore.txt에 있는 명령을 위에서부터 차례로 실행. 컨테이너, 볼륨, 폴더가 모두 이름에 restored와 날짜가 붙은 새것으로 만들어짐", "내용을 확인한 뒤, 원래 이름으로 쓰려면 restore.txt 맨 아래 두 줄을 # 없이 실행"],
    note: "restore.cmd가 없으면 restore.txt의 명령을 명령 프롬프트에서 실행. PowerShell에서는 먼저 cmd를 입력해 명령 프롬프트로 전환. 명령에 restored가 없으면 예전 버전으로 만든 백업이라 원래 볼륨과 폴더에 덮어씀. 그대로 실행하지 말고 -v 뒤의 볼륨 이름과 폴더를 새 이름으로 바꾼 뒤 실행. data로 시작하는 압축 파일은 볼륨 하나씩, container.json은 컨테이너의 모든 설정",
  },
  teamcity: {
    steps: ["같은 버전이거나 더 새로운 팀시티 설치. 켜지 않은 상태", "빈 데이터 폴더와 빈 데이터베이스 준비", "팀시티 프로그램의 bin 폴더에서 아래 명령 실행. 다른 데이터베이스를 쓰면 뒤에 -T database.properties 위치 추가", "artifacts 파일이 있으면 압축을 풀어 데이터 폴더의 system 폴더 안에 artifacts로 넣기", "팀시티 켜기"],
    command: 'maintainDB restore -A "새 데이터 폴더" -F "백업 폴더\\teamcity.zip"',
    url: "https://www.jetbrains.com/help/teamcity/restoring-teamcity-data-from-backup.html",
  },
  jenkins: { steps: ["젠킨스 끄기", "빈 젠킨스 홈 폴더를 새로 만들고 jenkins-home 파일의 압축 풀기", "폴더의 주인을 젠킨스가 쓰는 계정으로 변경", "젠킨스 켜기"], note: "백업할 때와 같은 버전이거나 더 새로운 젠킨스 필요", url: "https://www.jenkins.io/doc/book/system-administration/backing-up/" },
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
    <Popup title={`${TYPE_NAME[job.type]} 백업 복원 방법`} sign="restore" onClose={onClose}>
      {places.length > 1 && <select className={styles.from} value={from} aria-label="저장 위치" onChange={(e) => setFrom(e.target.value)}>{places.map(({ id, dest, drive }) => <option key={id} value={id}>{`${titleOf(job, id)}: ${drive ? cloudName(drive) : dest}`}</option>)}</select>}
      {(!isHeld(job.type) || fromDisk(job)) && <p>원래 폴더는 지우지 말고 이름만 변경. 잘못돼도 되돌릴 수 있음</p>}
      <ol className={styles.steps}>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
      {guide.command && <pre className={styles.command}>{forPc(guide.command, unix(guide.command), job)}</pre>}
      {systemOf(job) !== "windows" && first && <p className={styles.soft}>되살린 폴더의 주인을 서버가 쓰는 계정으로 변경. 예: sudo chown -R git:git 폴더</p>}
      {guide.note && <p className={styles.soft}>{forPc(guide.note, guide.note.replace(LONG, ""), job)}</p>}
      {guide.url && <p className={styles.soft}>자세한 순서: <a href={guide.url} target="_blank" rel="noopener noreferrer">{guide.url}</a></p>}
      <p className={styles.soft}>클로드나 코덱스에 이 순서를 보여 주면 함께 복구 가능</p>
    </Popup>
  );
}
