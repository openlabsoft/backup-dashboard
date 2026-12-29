import { MOST } from "@/lib/limits";
import { forPc } from "./me";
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
      <CheckField key="ssh" name="host" defaultValue={job.host} spellCheck={false} autoComplete="off" text="SSH 주소" example="예: root@192.168.0.10 (리눅스와 맥은 비밀번호 없이 sudo를 쓸 수 있는 계정, 윈도우는 관리자 계정)" use="remote" job={job.id} type={type} />
      <div className={styles.pair}>
        <label>SSH 포트 (비우면 22)<input name="port" type="number" min={1} max={MOST.port} defaultValue={job.port} /></label>
        <label>{must ? "컨테이너 이름" : "컨테이너 이름 (도커로 설치했을 때만)"}<input {...container} /></label>
      </div>
      <CheckField name="keyFile" defaultValue={job.keyFile} text="SSH 키 파일 위치 (비우면 이 PC의 기본 키)" example={forPc("예: C:\\Users\\이름\\.ssh\\id_ed25519 (비밀번호는 저장하지 않음)", "예: /home/이름/.ssh/id_ed25519 (비밀번호는 저장하지 않음)")} use="file" />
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
          <option value="ssh">다른 서버 (SSH로 연결)</option>
        </select>
      </label>
      {via === "docker"
        ? <CheckField key="docker" {...container} text="컨테이너 이름" example={`예: ${type}`} use="remote" type={type} />
        : (
          <>
            <Ssh job={job} type={type} container={{ ...container, onChange: (e) => setBox(e.target.value) }} />
            {type === "forgejo" && !box.trim() && <label>서비스 이름 (끄고 켤 때 씀. 비우면 forgejo)<input name="service" defaultValue={job.service} placeholder="forgejo" spellCheck={false} autoComplete="off" /></label>}
          </>
        )}
      <label key={`path ${via}`}>{type === "forgejo" ? "서버 안의 설정 파일 위치 (app.ini)" : "서버 안의 백업 폴더"}<input name="remotePath" defaultValue={same && job.remotePath ? job.remotePath : USUAL[type][via]} spellCheck={false} /></label>
    </>
  );
}
