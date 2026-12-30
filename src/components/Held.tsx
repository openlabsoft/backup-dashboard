import { explain } from "./explain";
import { useState } from "react";
import { asksUser, EXTRAS, FIRST_EXTRAS, type Held as Kind, type Via, viaOf, viasOf } from "@/lib/held";
import { MOST } from "@/lib/limits";
import type { Job } from "@/lib/types";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { Choose } from "./Choose";
import { Ssh } from "./Remote";
import { resize } from "./resize";
import ServiceField from "./ServiceField";

const VIA: Record<Via, string> = { local: "이 PC에 설치", docker: "이 PC의 도커", ssh: "SSH 서버" };
const USER: Partial<Record<Kind, string>> = { postgres: "postgres", mssql: "sa", mongodb: "root", mysql: "root", mariadb: "root", redis: "default", elasticsearch: "elastic" };
const PORT: Partial<Record<Kind, number>> = { postgres: 5432, mssql: 1433, mongodb: 27017, mysql: 3306, mariadb: 3306, redis: 6379, elasticsearch: 9200 };
const TOOLS: Kind[] = ["oracle", "postgres", "mssql", "mongodb", "mysql", "mariadb", "redis", "elasticsearch", "teamcity", "cassandra"];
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
      {via === "docker" && vias.length > 0 && <CheckField key="docker" {...container} text="컨테이너 이름" use="remote" job={job.id} type={type}><Choose use="container" into="container" title="컨테이너 고르기" job={job.id} type={type} /></CheckField>}
      {via === "ssh" && <Ssh job={job} type={type} container={container} must={type === "docker"} />}
      {type === "sqlite" && <CheckField name="source" text="SQLite 파일 위치" defaultValue={job.source} use="sqlite" onChange={(e) => onSource(e.target.value)} />}
      {type === "jenkins" && (here
        ? <>
          <CheckField name="source" text="젠킨스 홈 폴더" defaultValue={job.source} use="jenkins" onChange={(e) => onSource(e.target.value)} />
          <ServiceField job={job.id} type={type} value={job.service} of="젠킨스" />
        </>
        : <label key={`home ${inside}`}>서버 안의 젠킨스 홈 폴더<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : inside ? "/var/jenkins_home" : "/var/lib/jenkins"} spellCheck={false} /></label>)}
      {type === "teamcity" && (here
        ? <>
          <CheckField name="source" text="팀시티 데이터 폴더" defaultValue={job.source} use="remote" browse job={job.id} type={type} onChange={(e) => onSource(e.target.value)} />
          <ServiceField job={job.id} type={type} value={job.service} of="팀시티" />
        </>
        : <label key={`data ${inside}`}>서버 안의 팀시티 데이터 폴더<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : inside ? "/data/teamcity_server/datadir" : "/home/teamcity/.BuildServer"} spellCheck={false} /></label>)}
      {type === "teamcity" && via === "ssh" && !inside && <div className={styles.pair}><label>서비스 이름<input name="service" defaultValue={same ? job.service : ""} placeholder="teamcity" spellCheck={false} autoComplete="off" /></label><label>팀시티 프로그램의 bin 폴더<input name="tools" defaultValue={same ? job.tools : ""} placeholder="/opt/TeamCity/bin" spellCheck={false} autoComplete="off" /></label></div>}
      {type === "jenkins" && via === "ssh" && !inside && <label>서비스 이름<input name="service" defaultValue={same ? job.service : ""} placeholder="jenkins" spellCheck={false} autoComplete="off" /></label>}
      {asksUser(type) && (
        <>
          <div className={styles.pair}>
            <label>계정<input name="user" defaultValue={job.user} placeholder={inside || (type === "mssql" && here) ? undefined : USER[type]} spellCheck={false} autoComplete="off" /></label>
            <label>비밀번호<input name="password" type="password" placeholder={job.hasPassword ? "저장되어 있음" : ""} autoComplete="new-password" /></label>
          </div>
          <div className={styles.pair}>
            <label>포트<input name="dbPort" placeholder={String(PORT[type] ?? "")} type="number" min={1} max={MOST.port} defaultValue={job.dbPort} /></label>
            {type === "mssql" && !inside && <label>인스턴스 이름<input name="instance" defaultValue={job.instance} spellCheck={false} autoComplete="off" /></label>}
          </div>
        </>
      )}
      {type === "cassandra" && <label key={`data ${via}`}>데이터 폴더<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : "/var/lib/cassandra/data"} spellCheck={false} /></label>}
      {here && TOOLS.includes(type) && <CheckField name="tools" text="도구 폴더" defaultValue={job.tools} placeholder="자동" use="remote" browse job={job.id} type={type} />}
      {extras && (
        <div className={styles.along} role="group" aria-label="함께 백업할 것">
          <b>함께 백업할 것</b>
          <div className={styles.ways}>
            {type === "jenkins" && <label data-can="false"><input type="checkbox" checked readOnly onClick={(e) => explain(e.currentTarget, "항상 포함")} /><span><b>설정, 작업, 플러그인, 비밀 키</b></span></label>}
            {type === "teamcity" && <label data-can="false"><input type="checkbox" checked readOnly onClick={(e) => explain(e.currentTarget, "항상 포함")} /><span><b>설정, 프로젝트, 데이터베이스, 플러그인</b></span></label>}
            {type === "docker" && <label data-can="false"><input type="checkbox" checked readOnly onClick={(e) => explain(e.currentTarget, "항상 포함")} /><span><b>볼륨과 폴더, 컨테이너 설정</b></span></label>}
            {extras.map(({ id, name, big }) => <label key={id}><input type="checkbox" name="extras" value={id} checked={picked.includes(id)} onChange={(e) => setPicked(e.target.checked ? [...picked, id] : picked.filter((one) => one !== id))} /><span><b>{name}{big && <small>용량 클 수 있음</small>}</b></span></label>)}
          </div>
        </div>
      )}
    </>
  );
}
