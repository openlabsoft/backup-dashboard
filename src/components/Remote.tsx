import { MOST } from "@/lib/limits";
import { useState } from "react";
import type { Job, JobType } from "@/lib/types";
import styles from "./Backups.module.css";
import { resize } from "./resize";
import CheckField from "./CheckField";

// Where the settings of Forgejo, or the backups of GitLab, usually are.
const USUAL = {
  forgejo: { docker: "/data/gitea/conf/app.ini", ssh: "/etc/forgejo/app.ini" },
  gitlab: { docker: "/var/opt/gitlab/backups", ssh: "/var/opt/gitlab/backups" },
};

// How to reach a server over SSH, and the container there. must: there always is one.
export function Ssh({ job, type, container, must }: { job: Job; type: JobType; container: React.InputHTMLAttributes<HTMLInputElement>; must?: boolean }) {
  return (
    <>
      <CheckField key="ssh" name="host" defaultValue={job.host} spellCheck={false} autoComplete="off" text="SSH 주소" use="remote" job={job.id} type={type} />
      <div className={styles.pair}>
        <label>SSH 포트<input name="port" placeholder="22" type="number" min={1} max={MOST.port} defaultValue={job.port} /></label>
        <label>{must ? "컨테이너 이름" : "컨테이너 이름"}<input {...container} /></label>
      </div>
      <CheckField name="keyFile" defaultValue={job.keyFile} text="SSH 키 파일 위치" use="file" />
    </>
  );
}

// How to reach a Forgejo or GitLab server. One test button tries everything that is typed here.
export default function Remote({ job, type }: { job: Job; type: "forgejo" | "gitlab" }) {
  const [via, setVia] = useState<"docker" | "ssh">(job.via === "ssh" ? "ssh" : "docker");
  const [box, setBox] = useState(job.container ?? "");
  const same = (job.via ?? "docker") === via;
  const container = { name: "container", defaultValue: job.container, spellCheck: false, autoComplete: "off" };
  return (
    <>
      <label>서버가 있는 곳
        <select name="via" value={via} onChange={(e) => { const to = e.target.value as typeof via; resize(e.currentTarget, () => setVia(to)); }}>
          <option value="docker">이 PC의 도커</option>
          <option value="ssh">SSH 서버</option>
        </select>
      </label>
      {via === "docker"
        ? <CheckField key="docker" {...container} text="컨테이너 이름" use="remote" type={type} />
        : (
          <>
            <Ssh job={job} type={type} container={{ ...container, onChange: (e) => setBox(e.target.value) }} />
            {type === "forgejo" && !box.trim() && <label>서비스 이름<input name="service" defaultValue={job.service} placeholder="forgejo" spellCheck={false} autoComplete="off" /></label>}
          </>
        )}
      <label key={`path ${via}`}>{type === "forgejo" ? "서버 app.ini 위치" : "서버 안의 백업 폴더"}<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : USUAL[type][via]} spellCheck={false} /></label>
    </>
  );
}
