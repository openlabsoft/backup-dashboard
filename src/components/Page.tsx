import { useEffect, useRef, useState } from "react";
import type { Drive, Job, JobType } from "@/lib/types";
import { FIRST, folderName, givenName, needsTemp, onlyFiles, packsTwice } from "@/lib/steps";
import About from "./About";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { check } from "./check";
import { fill } from "./Choose";
import { Finder } from "./Finder";
import Ignored from "./Ignored";
import { TYPE_NAME } from "./kinds";
import Latest from "./Latest";
import { exe, forPc, me } from "./me";
import Remote from "./Remote";
import ServiceField from "./ServiceField";
import Storage from "./Storage";

const source = () => ({
  folder: { label: "원본 폴더", example: forPc("예: D:\\폴더 또는 \\\\PC이름\\폴더", "예: /home/이름/폴더") },
  perforce: { label: "서버 데이터 폴더", example: forPc("예: D:\\폴더 (db.user 파일이 있는 곳)", "예: /opt/perforce/root (db.user 파일이 있는 곳)") },
  svn: { label: "SVN 저장소 폴더", example: forPc("예: D:\\Repositories (저장소 하나 또는 여러 개가 들어 있는 폴더)", "예: /srv/svn (저장소 하나 또는 여러 개가 들어 있는 폴더)") },
  gitea: { label: "Gitea 폴더", example: forPc("예: D:\\Gitea (custom, data 폴더가 있는 곳)", "예: /var/lib/gitea (custom, data 폴더가 있는 곳)") },
});

// Where a page saves to: a folder ("folder"), Google Drive ("drive") or one of the others; files: as a folder, file by file.
export type Place = { store: string; files: boolean };
const asFilesOf = (type: JobType, method: string | undefined, files: boolean) => onlyFiles({ type, method: method as Job["method"] }) || (method === "copy" && files);

type Props = { job: Job; lender?: Drive; method?: string; untouched: boolean; connection?: Drive["connection"]; place: Place; onPlace: (place: Place) => void; onAll: () => void; onFilled: () => void };

// Everything that is set for one form of the backup files: their name, what is backed up, and where it goes.
export default function Page({ job, lender, method, untouched, connection, place, onPlace, onAll, onFilled }: Props) {
  const { type } = job;
  const page = useRef<HTMLDivElement>(null);
  const drive = place.store !== "folder";
  const asFiles = asFilesOf(type, method, place.files);
  const [from, setFrom] = useState(job.source); // what is to be backed up, as typed now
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

  // Used only while a backup runs. It stands above the way of uploading: where that choice makes it needless, its place stays, so that nothing moves.
  const needed = needsTemp({ type, method: method as Job["method"], drive: drive ? { files: asFiles } : undefined });
  const keeps = drive && method === "copy";
  const temp = (
    <div className={styles.group} hidden={!needed && !keeps} data-off={!needed} inert={!needed}>
      <h3>중간 저장 폴더 설정</h3>
      <div className={styles.pair}>
        <CheckField name="tempDir" text="중간 저장 폴더" example={forPc("예: D:\\중간저장", "예: /var/tmp/backup")} defaultValue={job.tempDir} use="save" />
        <About title="중간 저장 폴더란?">
          <p>백업하는 동안만 쓰는 폴더. {drive ? "다 올리고 나면" : "저장할 위치로 다 복사하고 나면"} 여기 만든 파일 삭제</p>
          <ul>
            <li>폴더가 없으면 백업을 시작할 때 자동 생성. 없는 드라이브는 생성 불가</li>
            <li>실패하거나 취소해도 삭제. 백업 중에 PC가 꺼져서 남은 것은 다음 백업을 시작할 때 삭제</li>
            <li>이 프로그램이 만든 것만 삭제. 폴더와 안에 있던 다른 파일, 원본은 유지</li>
            <li>{packsTwice({ type, method: method as Job["method"], drive: drive ? { files: asFiles } : undefined }) ? "백업 두 개가 들어갈 빈 공간 필요" : "백업 하나가 통째로 들어갈 빈 공간 필요"}</li>
          </ul>
        </About>
      </div>
    </div>
  );

  return (
    <div className={styles.page} ref={page}>
      {named ? <CheckField name="prefix" text="백업 파일 이름" example={`뒤에 날짜 추가. 예: ${job.prefix || FIRST[type]}-20261228-213000`} defaultValue={job.prefix} maxLength={60} use="prefix" job={job.id} /> : <input type="hidden" name="prefix" defaultValue={job.prefix} />}
      <div className={styles.group}>
        <h3>{TYPE_NAME[type]} 위치 설정</h3>
        {type === "perforce" || type === "gitea" || type === "svn" ? <Finder type={type} now={untouched} onFilled={onFilled}>{all}</Finder> : <div className={styles.right}>{all}</div>}
        {(type === "forgejo" || type === "gitlab") && <Remote job={job} type={type} />}
        {type === "svn" && <ServiceField job={job.id} type={type} value={job.service} of="SVN" example={forPc("예: VisualSVNServer (서버 없이 폴더로만 쓰면 비워 둠)", me.system === "mac" ? "예: homebrew.mxcl.subversion (서버 없이 폴더로만 쓰면 비워 둠)" : "예: svnserve (서버 없이 폴더로만 쓰면 비워 둠)")} />}
        {type === "svn" && <CheckField name="program" text={`${exe("svnadmin")} 위치`} example={forPc("예: C:\\Program Files\\VisualSVN Server\\bin\\svnadmin.exe", "예: /usr/bin/svnadmin")} defaultValue={job.program} use="svnadmin" />}
        {type === "perforce" && (
          <div className={styles.pair}>
            <CheckField name="address" text="서버 주소" example="예: localhost:1666" defaultValue={job.address} use="address" />
            <ServiceField job={job.id} type={type} value={job.service} of="퍼포스" example={forPc("예: Perforce", me.system === "mac" ? "예: com.perforce.p4d" : "예: p4d")} />
          </div>
        )}
        {type === "perforce" && <div hidden={method !== "checkpoint"}><CheckField name="program" text={`${exe("p4d")} 위치`} example={forPc("예: C:\\Program Files\\Perforce\\Server\\p4d.exe", "예: /opt/perforce/sbin/p4d")} defaultValue={job.program} use="p4d" /></div>}
        {type === "gitea" && <div hidden={method !== "dump"}><CheckField name="program" text="실행 파일 위치" example={forPc("예: D:\\Gitea\\gitea-28.4.0-windows-amd64.exe", "예: /usr/local/bin/gitea")} defaultValue={job.program} use="program" /></div>}
        {type !== "forgejo" && type !== "gitlab" && <CheckField name="source" text={source()[type].label} example={source()[type].example} defaultValue={job.source} use={type} onChange={(e) => { setFrom(e.target.value); nameAfter(e.target.value); }} />}
        {type === "folder" && <><Ignored saved={job.skip ?? []} at={from} /><Latest saved={!!job.latest} at={from} /></>}
        {type === "gitea" && (
          <>
            <CheckField name="configFile" text="설정 파일 위치" example={forPc("예: D:\\Gitea\\custom\\conf\\app.ini", "예: /etc/gitea/app.ini")} defaultValue={job.configFile} use="file" />
            <div className={styles.pair}>
              <ServiceField job={job.id} type={type} value={job.service} of="Gitea" example={forPc("예: gitea", me.system === "mac" ? "예: homebrew.mxcl.gitea" : "예: gitea")} />
              <CheckField name="healthUrl" text="상태 확인 주소" example="예: http://localhost:3100/api/healthz" defaultValue={job.healthUrl} use="health" />
            </div>
          </>
        )}
      </div>
      <Storage job={job} lender={lender} method={method ?? ""} connection={connection} temp={temp} onDrive={(store) => onPlace({ ...place, store })} onFiles={(files) => onPlace({ ...place, files })} />
    </div>
  );
}
