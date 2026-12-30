import { useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { isHeld } from "@/lib/held";
import { FIRST, folderName, givenName, needsTemp, onlyFiles } from "@/lib/steps";
import Also from "./Also";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { CopyStores } from "./Copies";
import { check } from "./check";
import { fill } from "./Choose";
import Dim from "./Dim";
import { Finder } from "./Finder";
import Held from "./Held";
import Ignored from "./Ignored";
import { TYPE_NAME } from "./kinds";
import Latest from "./Latest";
import { exe, forPc, systemOf } from "./me";
import { formName } from "./Method";
import { Numbered } from "./Part";
import { partOf } from "./parts";
import Remote from "./Remote";
import ServiceField from "./ServiceField";
import Storage from "./Storage";

const source = () => ({
  folder: { label: "원본 폴더", example: forPc("예: D:\\폴더 또는 \\\\PC이름\\폴더", "예: /home/이름/폴더") },
  perforce: { label: "서버 데이터 폴더", example: forPc("예: D:\\폴더 (db.user 파일이 있는 곳)", "예: /opt/perforce/root (db.user 파일이 있는 곳)") },
  svn: { label: "SVN 저장소 폴더", example: forPc("예: D:\\Repositories (저장소 하나 또는 여러 개가 들어 있는 폴더)", "예: /srv/svn (저장소 하나 또는 여러 개가 들어 있는 폴더)") },
  gitea: { label: "Gitea 폴더", example: forPc("예: D:\\Gitea (custom, data 폴더가 있는 곳)", "예: /var/lib/gitea (custom, data 폴더가 있는 곳)") },
});

type Props = { job: Job; lender?: Drive; method?: string; untouched: boolean; begun: boolean; connections: Record<string, Drive["connection"]>; places: { id: string; job: Job; store: string }[]; onStore: (id: string, store: string) => void; onAdd: () => string; onRemove: (id: string) => void; children: React.ReactNode; onAll: () => void; onFilled: () => void };

// What the backup files are like (the choice itself comes as `children`), what is backed up, and where it goes.
export default function Page({ job, lender, method, untouched, begun, connections, places, onStore, onAdd, onRemove, children, onAll, onFilled }: Props) {
  const { type } = job;
  const held = isHeld(type);
  const page = useRef<HTMLDivElement>(null);
  const [first, ...more] = places;
  const [from, setFrom] = useState(job.source); // what is to be backed up, as typed now
  const [config, setConfig] = useState(job.configFile ?? "");
  const all = <button type="button" onClick={onAll}>모두 테스트</button>;
  const named = method !== "copy" && method !== "hotcopy" && method !== "sync"; // a folder that is copied as it is makes no file that has a name

  // Until it has a name of its own, a folder gives its name to the backup files.
  const given = useRef(type === "folder" && !job.source && givenName(job.prefix) ? job.prefix : undefined);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  function nameAfter(source: string) {
    clearTimeout(wait.current);
    if (given.current === undefined) return;
    wait.current = setTimeout(async () => {
      const box = page.current?.querySelector<HTMLInputElement>('input[name="prefix"]');
      const wanted = folderName(source) || job.prefix!;
      for (let n = 1; n < 30; n++) {
        const one = n === 1 ? wanted : `${wanted}-${String(n).padStart(2, "0")}`;
        if (!box || box.value !== given.current || one === given.current) return; // somebody typed a name
        if (!(await check({ value: one, use: "prefix", job: job.id })).good) continue;
        if (box.value !== given.current) return;
        given.current = one;
        fill(box, one);
        box.closest(`.${styles.field}`)?.querySelector<HTMLButtonElement>("button[data-test]")?.click();
        return;
      }
    }, 400);
  }
  useEffect(() => () => clearTimeout(wait.current), []);

  // Used only while a backup runs.
  const needed = needsTemp({ type, method: method as Job["method"], drive: first.store !== "folder" ? { files: onlyFiles({ type, method: method as Job["method"] }) } : undefined, more });
  const temp = (
    <Dim off={!needed}>
      <CheckField name="tempDir" text="중간 저장 폴더" example={forPc("예: D:\\중간저장", "예: /var/tmp/backup")} defaultValue={job.tempDir} use="save" />
    </Dim>
  );

  return (
    <div className={styles.page} data-page ref={page}>
      <Numbered lead still id={partOf(job, "form")} first={begun} must={begun} title="백업 파일 양식" brief={(value) => [formName({ type, method: method as Job["method"] }) ?? "", named && value("prefix")]}>
        {children}
        <Dim off={!named}><CheckField name="prefix" text="백업 파일 이름" example={`뒤에 날짜 추가. 예: ${job.prefix || FIRST[type]}-20261228-213000`} defaultValue={job.prefix} maxLength={60} use="prefix" job={job.id} /></Dim>
      </Numbered>
      <Numbered id={partOf(job, "source")} first={begun} must={begun} title={type === "folder" ? "대상 폴더 위치" : <>{TYPE_NAME[type]} 위치 설정</>} brief={(value) => [value("source") || [value("host"), value("container"), value("remotePath")].filter(Boolean).join(" ")]}>
        {type === "perforce" || type === "gitea" || type === "svn" || (held && type !== "sqlite") ? <Finder type={type} now={untouched} onFilled={onFilled}>{all}</Finder> : <div className={styles.right}>{all}</div>}
        {held && <Held job={job} type={type} onSource={setFrom} />}
        {(type === "forgejo" || type === "gitlab") && <Remote job={job} type={type} />}
        {type === "svn" && <ServiceField job={job.id} type={type} value={job.service} of="SVN" example={forPc("예: VisualSVNServer (서버 없이 폴더로만 쓰면 비워 둠)", systemOf() === "mac" ? "예: homebrew.mxcl.subversion (서버 없이 폴더로만 쓰면 비워 둠)" : "예: svnserve (서버 없이 폴더로만 쓰면 비워 둠)")} />}
        {type === "svn" && <CheckField name="program" text={`${exe("svnadmin")} 위치`} example={forPc("예: C:\\Program Files\\VisualSVN Server\\bin\\svnadmin.exe", "예: /usr/bin/svnadmin")} defaultValue={job.program} use="svnadmin" />}
        {type === "perforce" && (
          <div className={styles.pair}>
            <CheckField name="address" text="서버 주소" example="예: localhost:1666" defaultValue={job.address} use="address" />
            <ServiceField job={job.id} type={type} value={job.service} of="퍼포스" example={forPc("예: Perforce", systemOf() === "mac" ? "예: com.perforce.p4d" : "예: p4d")} />
          </div>
        )}
        {type === "perforce" && <Dim off={method !== "checkpoint"}><CheckField name="program" text={`${exe("p4d")} 위치`} example={forPc("예: C:\\Program Files\\Perforce\\Server\\p4d.exe", "예: /opt/perforce/sbin/p4d")} defaultValue={job.program} use="p4d" /></Dim>}
        {type === "gitea" && <Dim off={method !== "dump"}><CheckField name="program" text="실행 파일 위치" example={forPc("예: D:\\Gitea\\gitea-28.4.0-windows-amd64.exe", "예: /usr/local/bin/gitea")} defaultValue={job.program} use="program" /></Dim>}
        {type !== "forgejo" && type !== "gitlab" && !held && <CheckField name="source" text={source()[type].label} example={source()[type].example} defaultValue={job.source} use={type} onChange={(e) => { setFrom(e.target.value); nameAfter(e.target.value); }} />}
        {type === "folder" && <><Ignored saved={job.skip ?? []} at={from} /><Latest saved={!!job.latest} at={from} /></>}
        {type === "gitea" && (
          <>
            <CheckField name="configFile" text="설정 파일 위치" example={forPc("예: D:\\Gitea\\custom\\conf\\app.ini", "예: /etc/gitea/app.ini")} defaultValue={job.configFile} use="file" onChange={(e) => setConfig(e.target.value)} />
            <Dim off={method === "dump"}><Also saved={job.also ?? []} source={from} configFile={config} /></Dim>
            <div className={styles.pair}>
              <ServiceField job={job.id} type={type} value={job.service} of="Gitea" example={forPc("예: gitea", systemOf() === "mac" ? "예: homebrew.mxcl.gitea" : "예: gitea")} />
              <CheckField name="healthUrl" text="상태 확인 주소" example="예: http://localhost:3100/api/healthz" defaultValue={job.healthUrl} use="health" />
            </div>
          </>
        )}
      </Numbered>
      <Storage begun={begun} job={first.job} lender={lender} method={method ?? ""} connection={connections[first.id]} temp={temp} onStore={(store) => onStore(first.id, store)} more={more} connections={connections} onMore={onStore} onAdd={onAdd} onRemove={onRemove} locked={places.some((p) => p.store === "folder")} />
      <CopyStores begun={begun} job={job} sync={method === "sync"} />
    </div>
  );
}
