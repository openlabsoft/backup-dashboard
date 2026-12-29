import { useState } from "react";
import { asksUser, EXTRAS, FIRST_EXTRAS, type Held as Kind, type Via, viaOf, viasOf } from "@/lib/held";
import { MOST } from "@/lib/limits";
import type { Job } from "@/lib/types";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { Choose } from "./Choose";
import { forPc, systemOf } from "./me";
import { Ssh } from "./Remote";
import { resize } from "./resize";
import ServiceField from "./ServiceField";

const VIA: Record<Via, string> = { local: "이 PC에 설치", docker: "이 PC의 도커", ssh: "다른 리눅스 서버 (SSH로 연결)" };
const USER: Partial<Record<Kind, string>> = { postgres: "postgres", mssql: "sa", mongodb: "root", mysql: "root", mariadb: "root", redis: "default", elasticsearch: "elastic" };
const PORT: Partial<Record<Kind, number>> = { postgres: 5432, mssql: 1433, mongodb: 27017, mysql: 3306, mariadb: 3306, redis: 6379, elasticsearch: 9200 };
const TOOLS: Partial<Record<Kind, [windows: string, others: string]>> = {
  oracle: ["예: C:\\app\\oracle\\product\\21c\\dbhomeXE\\bin (expdp.exe가 있는 곳)", "예: /opt/oracle/product/21c/dbhomeXE/bin (expdp가 있는 곳)"],
  postgres: ["예: C:\\Program Files\\PostgreSQL\\17\\bin (pg_dumpall.exe가 있는 곳)", "예: /usr/lib/postgresql/17/bin (pg_dumpall이 있는 곳)"],
  mssql: ["예: C:\\Program Files\\Microsoft SQL Server\\Client SDK\\ODBC\\180\\Tools\\Binn (SQLCMD.EXE가 있는 곳)", "예: /opt/mssql-tools18/bin (sqlcmd가 있는 곳)"],
  mongodb: ["예: C:\\Program Files\\MongoDB\\Tools\\100\\bin (mongodump.exe가 있는 곳)", "예: /usr/bin (mongodump가 있는 곳)"],
  mysql: ["예: C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin (mysqldump.exe가 있는 곳)", "예: /usr/bin (mysqldump가 있는 곳)"],
  mariadb: ["예: C:\\Program Files\\MariaDB 11.4\\bin (mariadb-dump.exe가 있는 곳)", "예: /usr/bin (mariadb-dump가 있는 곳)"],
  redis: ["예: C:\\Program Files\\Redis (redis-cli.exe가 있는 곳)", "예: /usr/bin (redis-cli가 있는 곳)"],
  elasticsearch: ["예: C:\\Windows\\System32 (curl.exe가 있는 곳)", "예: /usr/bin (curl이 있는 곳)"],
  teamcity: ["예: C:\\TeamCity\\bin (maintainDB.cmd가 있는 곳)", "예: /opt/TeamCity/bin (maintainDB.sh가 있는 곳)"],
  cassandra: ["", "예: /opt/cassandra/bin (nodetool이 있는 곳)"],
};
// What has to be known about one kind.
const NOTE: Partial<Record<Kind, string>> = {
  oracle: "비밀번호 없이 오라클을 설치한 계정으로 연결. 열려 있는 데이터베이스(PDB)를 모두 백업",
  mongodb: "복제 세트가 아니면 덤프하는 동안 쓰기를 정지하고 자동으로 다시 시작. 읽기는 계속 가능. mongosh 필요",
  redis: "데이터만 백업. 설정 파일(redis.conf)은 일반 폴더 백업 필요",
  elasticsearch: "elasticsearch.yml에 path.repo 설정 필요. Elasticsearch가 백업을 만들 폴더를 정하는 설정",
  cassandra: "이 서버의 데이터만 백업. 서버가 여러 대이면 서버마다 백업 하나씩 필요",
  docker: "백업하는 동안 이 컨테이너와, 같은 볼륨에 쓰는 다른 컨테이너만 정지하고 자동으로 다시 시작",
  teamcity: "백업하는 동안 팀시티를 정지하고 자동으로 다시 시작. 빌드 에이전트는 계속 켜져 있음",
  jenkins: "백업하는 동안 젠킨스를 정지하고 자동으로 다시 시작. 진행 중이던 빌드는 중단됨. 백업 파일에 젠킨스의 비밀 키가 들어 있음",
};

// Where a database, a container or Jenkins is, who signs in, and what goes along. One test button tries everything that is typed here.
export default function Held({ job, type, onSource }: { job: Job; type: Kind; onSource: (at: string) => void }) {
  const [via, setVia] = useState(viaOf(job));
  const [box, setBox] = useState(job.container ?? "");
  const [picked, setPicked] = useState(job.extras ?? FIRST_EXTRAS[type] ?? []);
  const vias = viasOf(type), same = viaOf(job) === via, here = via === "local", extras = EXTRAS[type];
  const container = { name: "container", defaultValue: job.container, spellCheck: false, autoComplete: "off", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setBox(e.target.value) };
  const inside = via === "docker" || !!box.trim();
  return (
    <>
      {vias.length > 1 && (
        <label>{type === "docker" ? "컨테이너가 있는 곳" : "서버가 있는 곳"}
          <select name="via" value={via} onChange={(e) => { const to = e.target.value as Via; resize(e.currentTarget, () => setVia(to)); }}>{vias.map((one) => <option key={one} value={one}>{VIA[one]}</option>)}</select>
        </label>
      )}
      {via === "docker" && vias.length > 0 && <CheckField key="docker" {...container} text="컨테이너 이름" example={type === "docker" ? "예: my-server" : `예: ${type}`} use="remote" job={job.id} type={type}><Choose use="container" into="container" title="컨테이너 고르기" job={job.id} type={type} /></CheckField>}
      {via === "ssh" && <Ssh job={job} type={type} container={container} must={type === "docker"} />}
      {type === "sqlite" && <CheckField name="source" text="SQLite 파일 위치" example={forPc("예: D:\\게임\\data.db (폴더를 입력하면 그 안의 SQLite 파일 모두)", "예: /srv/game/data.db (폴더를 입력하면 그 안의 SQLite 파일 모두)")} defaultValue={job.source} use="sqlite" onChange={(e) => onSource(e.target.value)} />}
      {type === "jenkins" && (here
        ? <>
          <CheckField name="source" text="젠킨스 홈 폴더" example={forPc("예: C:\\ProgramData\\Jenkins\\.jenkins (config.xml 파일이 있는 곳)", "예: /var/lib/jenkins (config.xml 파일이 있는 곳)")} defaultValue={job.source} use="jenkins" onChange={(e) => onSource(e.target.value)} />
          <ServiceField job={job.id} type={type} value={job.service} of="젠킨스" example={forPc("예: Jenkins", systemOf() === "mac" ? "예: homebrew.mxcl.jenkins-lts" : "예: jenkins")} />
        </>
        : <label key={`home ${inside}`}>서버 안의 젠킨스 홈 폴더<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : inside ? "/var/jenkins_home" : "/var/lib/jenkins"} spellCheck={false} /></label>)}
      {type === "teamcity" && (here
        ? <>
          <CheckField name="source" text="팀시티 데이터 폴더" example={forPc("예: C:\\ProgramData\\JetBrains\\TeamCity (config 폴더가 있는 곳)", "예: /home/teamcity/.BuildServer (config 폴더가 있는 곳)")} defaultValue={job.source} use="remote" browse job={job.id} type={type} onChange={(e) => onSource(e.target.value)} />
          <ServiceField job={job.id} type={type} value={job.service} of="팀시티" example={forPc("예: TeamCity", systemOf() === "mac" ? "예: jetbrains.teamcity.server" : "예: teamcity")} />
        </>
        : <label key={`data ${inside}`}>서버 안의 팀시티 데이터 폴더<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : inside ? "/data/teamcity_server/datadir" : "/home/teamcity/.BuildServer"} spellCheck={false} /></label>)}
      {type === "teamcity" && via === "ssh" && !inside && <div className={styles.pair}><label>서비스 이름 (비우면 teamcity)<input name="service" defaultValue={same ? job.service : ""} placeholder="teamcity" spellCheck={false} autoComplete="off" /></label><label>팀시티 프로그램의 bin 폴더 (비우면 자동으로 찾음)<input name="tools" defaultValue={same ? job.tools : ""} placeholder="/opt/TeamCity/bin" spellCheck={false} autoComplete="off" /></label></div>}
      {type === "jenkins" && via === "ssh" && !inside && <label>서비스 이름 (비우면 jenkins)<input name="service" defaultValue={same ? job.service : ""} placeholder="jenkins" spellCheck={false} autoComplete="off" /></label>}
      {asksUser(type) && (
        <>
          <div className={styles.pair}>
            <label>{inside ? "계정 (비우면 컨테이너를 만들 때 정한 계정)" : type === "mssql" && here ? "계정 (비우면 이 프로그램을 켠 윈도우 계정)" : type === "redis" || type === "elasticsearch" || type === "mongodb" ? "계정 (로그인 없이 쓰면 비움)" : `계정 (비우면 ${USER[type]})`}<input name="user" defaultValue={job.user} placeholder={USER[type]} spellCheck={false} autoComplete="off" /></label>
            <label>{inside ? "비밀번호 (비우면 컨테이너를 만들 때 정한 것)" : "비밀번호"}<input name="password" type="password" placeholder={job.hasPassword ? "저장되어 있음" : ""} autoComplete="new-password" /></label>
          </div>
          <div className={styles.pair}>
            <label>포트 (비우면 {PORT[type]})<input name="dbPort" type="number" min={1} max={MOST.port} defaultValue={job.dbPort} /></label>
            {type === "mssql" && here && <label>인스턴스 이름 (기본 인스턴스이면 비움)<input name="instance" defaultValue={job.instance} placeholder="SQLEXPRESS" spellCheck={false} autoComplete="off" /></label>}
          </div>
        </>
      )}
      {type === "cassandra" && <label key={`data ${via}`}>데이터 폴더<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : "/var/lib/cassandra/data"} spellCheck={false} /></label>}
      {here && TOOLS[type] && <CheckField name="tools" text="도구 폴더 (비우면 자동으로 찾음)" example={forPc(...TOOLS[type])} defaultValue={job.tools} placeholder="자동" use="remote" browse job={job.id} type={type} />}
      {extras && (
        <div className={styles.along} role="group" aria-label="함께 백업할 것">
          <b>함께 백업할 것</b>
          <div className={styles.ways}>
            {type === "jenkins" && <label data-can="false"><input type="checkbox" checked disabled readOnly /><span><b>설정, 작업, 플러그인, 비밀 키</b>항상 포함</span></label>}
            {type === "teamcity" && <label data-can="false"><input type="checkbox" checked disabled readOnly /><span><b>설정, 프로젝트, 데이터베이스, 플러그인</b>항상 포함</span></label>}
            {type === "docker" && <label data-can="false"><input type="checkbox" checked disabled readOnly /><span><b>볼륨과 폴더, 컨테이너 설정</b>항상 포함</span></label>}
            {extras.map(({ id, name, about, big }) => <label key={id}><input type="checkbox" name="extras" value={id} checked={picked.includes(id)} onChange={(e) => setPicked(e.target.checked ? [...picked, id] : picked.filter((one) => one !== id))} /><span><b>{name}{big && <small>용량 클 수 있음</small>}</b>{about}</span></label>)}
          </div>
        </div>
      )}
      {NOTE[type] && <p className={styles.soft}>{NOTE[type]}</p>}
    </>
  );
}
