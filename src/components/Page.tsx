import { useEffect, useId, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { isHeld } from "@/lib/held";
import { folderName, givenName, needsTemp, onlyFiles } from "@/lib/steps";
import { OURS } from "@/lib/virtual-id";
import { noChain } from "@/lib/chain";
import Also from "./Also";
import styles from "./Backups.module.css";
import Chain from "./Chain";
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
import { exe } from "./me";
import { formName } from "./Method";
import Fold from "./Fold";
import { Numbered } from "./Part";
import { Road } from "./Lies";
import { cut } from "./folder-names";
import Remote from "./Remote";
import ServiceField from "./ServiceField";
import Storage from "./Storage";

const SOURCE = { folder: "원본 폴더", perforce: "서버 데이터 폴더", svn: "SVN 저장소 폴더", gitea: "Gitea 폴더" };

type Props = { job: Job; kept: boolean; lender?: Drive; method?: string; untouched: boolean; begun: boolean; connections: Record<string, Drive["connection"]>; places: { id: string; job: Job; store: string }[]; onStore: (id: string, store: string) => void; onAdd: () => string; onRemove: (id: string) => void; children: React.ReactNode; onAll: () => void; onFilled: () => void };

// What the backup files are like (the choice itself comes as `children`), what is backed up, and where it goes.
export default function Page({ job, kept, lender, method, untouched, begun, connections, places, onStore, onAdd, onRemove, children, onAll, onFilled }: Props) {
  const { type } = job;
  const held = isHeld(type);
  const page = useRef<HTMLDivElement>(null);
  const [first, ...more] = places;
  const [from, setFrom] = useState(job.source); // what is to be backed up, as typed now
  const inspect = job.id.startsWith(OURS) ? "" : from; // Never scan a real folder for a virtual card.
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
  const needed = needsTemp({ type, method: method as Job["method"], drive: first.store !== "folder" ? { files: onlyFiles({ type, method: method as Job["method"] }) } : undefined, more: more.map(({ id }) => ({ aside: job.more?.find((p) => p.id === id)?.aside })) });
  const tempTitle = useId();

  return (
    <div className={styles.page} data-page ref={page}>
      <Numbered lead still title="백업 파일 양식" brief={(value) => [formName({ type, method: method as Job["method"] }) ?? "", named && value("prefix")]}>
        {children}
        <Dim off={!named}><CheckField name="prefix" text="백업 파일 이름" defaultValue={job.prefix} maxLength={60} use="prefix" job={job.id} /></Dim>
        <Chain saved={job.chain} no={noChain({ type, method: method as Job["method"] })} />
      </Numbered>
      <Numbered title={type === "folder" ? "대상 폴더 위치" : <>{TYPE_NAME[type]} 위치 설정</>} brief={(value) => [value("source") || [value("host"), value("container"), value("remotePath")].filter(Boolean).join(" ")]}>
        {type === "perforce" || type === "gitea" || type === "svn" || (held && type !== "sqlite") ? <Finder type={type} now={untouched} onFilled={onFilled}>{all}</Finder> : <div className={styles.right}>{all}</div>}
        {held && <Held job={job} type={type} onSource={setFrom} />}
        {(type === "forgejo" || type === "gitlab") && <Remote job={job} type={type} />}
        {type === "svn" && <ServiceField job={job.id} type={type} value={job.service} of="SVN" />}
        {type === "svn" && <CheckField name="program" text={`${exe("svnadmin")} 위치`} defaultValue={job.program} use="svnadmin" />}
        {type === "perforce" && (
          <div className={styles.pair}>
            <CheckField name="address" text="서버 주소" defaultValue={job.address} use="address" />
            <ServiceField job={job.id} type={type} value={job.service} of="퍼포스" />
          </div>
        )}
        {type === "perforce" && <Dim off={method !== "checkpoint"}><CheckField name="program" text={`${exe("p4d")} 위치`} defaultValue={job.program} use="p4d" /></Dim>}
        {type === "gitea" && <Dim off={method !== "dump"}><CheckField name="program" text="실행 파일 위치" defaultValue={job.program} use="program" /></Dim>}
        {type !== "forgejo" && type !== "gitlab" && !held && <CheckField name="source" text={SOURCE[type]} defaultValue={job.source} use={type} onChange={(e) => { setFrom(e.target.value); nameAfter(e.target.value); }} />}
        {type === "folder" && <><Ignored saved={job.skip ?? []} at={inspect} /><Latest saved={!!job.latest} at={inspect} /></>}
        {type === "gitea" && (
          <>
            <CheckField name="configFile" text="설정 파일 위치" defaultValue={job.configFile} use="file" onChange={(e) => setConfig(e.target.value)} />
            <Dim off={method === "dump"}><Also saved={job.also ?? []} source={inspect} configFile={config} /></Dim>
            <div className={styles.pair}>
              <ServiceField job={job.id} type={type} value={job.service} of="Gitea" />
              <CheckField name="healthUrl" text="상태 확인 주소" defaultValue={job.healthUrl} use="health" />
            </div>
          </>
        )}
      </Numbered>
      <div className={styles.stepped}>
        <Fold open={needed} className={styles.step}>
          <Numbered data-temp title={<span id={tempTitle}>중간 저장 폴더</span>} brief={(value) => [value("tempDir") && <Road key="at" path={cut(value("tempDir"))} />]}>
            <CheckField name="tempDir" text="중간 저장 폴더" aria-labelledby={tempTitle} defaultValue={job.tempDir} use="save" />
          </Numbered>
        </Fold>
        <Storage place={first.id} begun={begun} job={first.job} lender={lender} method={method ?? ""} connection={connections[first.id]} onStore={(store) => onStore(first.id, store)} more={more} connections={connections} onMore={onStore} onAdd={onAdd} onRemove={onRemove} locked={places.some((p) => p.store === "folder")} clouds={places.some((p) => p.store !== "folder")} />
      </div>
      <hr className={styles.storeDivider} />
      <CopyStores begun={begun} kept={kept} job={job} sync={method === "sync"} />
    </div>
  );
}
