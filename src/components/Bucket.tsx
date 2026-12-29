import { useId } from "react";
import type { Drive, Job, S3 } from "@/lib/types";
import { signsIn } from "@/lib/steps";
import styles from "./Backups.module.css";
import Caption from "./Caption";
import CheckField from "./CheckField";
import { Choose, Region } from "./Choose";
import type { Begin } from "./GoogleDrive";
import Keys from "./Keys";
import { BUCKETS } from "./places";
import { Source } from "./WebLink";

// What Amazon S3 and the others ask for, each in its own words.
export default function Bucket({ job, kind, connection, beginRef }: { job: Job; kind: S3["kind"]; connection?: Drive["connection"]; beginRef: Begin }) {
  const id = useId();
  const asks = BUCKETS[kind];
  const s3 = job.drive?.s3;
  const kept = s3?.kind === kind ? s3 : undefined; // what was saved, but only for the same place
  return (
    <div className={styles.fields}>
      {asks.region && <label><Caption text={asks.region.text} example={asks.region.example} />{asks.region.list ? <Region list={asks.region.list} saved={kept?.region} /> : <input name="s3Region" defaultValue={kept?.region} autoComplete="off" spellCheck={false} />}</label>}
      <div className={styles.field}>
        <div className={styles.head}><label htmlFor={`${id}-access`}><Caption text={asks.access} example={asks.example ?? ""} /></label><Keys kind={kind} /><Source url={asks.url} of={asks.access} word={asks.open} /></div>
        <input id={`${id}-access`} name="s3AccessKey" defaultValue={kept?.accessKey} autoComplete="off" spellCheck={false} />
      </div>
      {asks.secret && <div className={styles.field}>
        <div className={styles.head}><label htmlFor={`${id}-secret`}><Caption text={asks.secret} example={kept && job.drive?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : "저장한 뒤에는 다시 보이지 않음"} /></label><Keys kind={kind} secret /><Source url={asks.url} of={asks.secret} word={asks.open} /></div>
        <input id={`${id}-secret`} name="s3SecretKey" placeholder={kept && job.drive?.hasSecret ? "•".repeat(35) : undefined} className={styles.secret} autoComplete="off" spellCheck={false} />
      </div>}
      {asks.bucket && <CheckField text={asks.bucket} example="찾아보기를 누르면 만들어 둔 것이 나옴" name="s3Bucket" defaultValue={kept?.bucket} use="s3" job={job.id} autoComplete="off" spellCheck={false}><Choose use="s3" into="s3Bucket" title={asks.bucket} job={job.id} /></CheckField>}
      {signsIn({ kind }) ? <CheckField text="안에 만들 폴더" example="비워 두면 맨 위에 저장. 없으면 자동 생성" name="s3Prefix" defaultValue={kept ? kept.prefix : "backup"} use="s3" job={job.id} stamp={connection} connect={kept && connection === "ok" ? undefined : async () => (await beginRef.current?.()) ?? ""} autoComplete="off" spellCheck={false} /> : <label><Caption text="안에 만들 폴더" example="비워 두면 맨 위에 저장. 없으면 자동 생성" /><input name="s3Prefix" defaultValue={kept?.prefix} autoComplete="off" spellCheck={false} /></label>}
    </div>
  );
}
