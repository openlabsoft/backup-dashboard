import { useEffect, useState } from "react";
import { cloudName, needsTemp } from "@/lib/steps";
import type { JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import { Sign } from "./Icon";
import { may, me } from "./me";
import { formName } from "./Method";
import Steady from "./Steady";

export type Place = "source" | "temp" | "save";

// Where a backup comes from and where it goes, a line for each, with buttons to open it and to copy its address.
export default function Where({ job, onOpen }: { job: JobView; onOpen: (which: Place) => void }) {
  const [done, setDone] = useState<{ of: Place; good: boolean } | null>(null);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), 2500);
    return () => clearTimeout(timer);
  }, [done]);
  const remote = job.type === "forgejo" || job.type === "gitlab";
  const web = job.drive?.folder.startsWith("https://") ? job.drive.folder : "";
  const form = formName(job);
  const lines: { of: Place; label: string; at?: string; cloud?: string; left?: string[] }[] = [
    remote ? { of: "source", label: "백업할 서버", at: [job.host || job.container, job.remotePath].filter(Boolean).join(" ") } : { of: "source", label: "원본 폴더", at: job.source, left: job.type === "folder" ? job.skip : undefined },
    ...(needsTemp(job) ? [{ of: "temp" as const, label: "중간 저장 폴더", at: job.tempDir }] : []),
    { of: "save", label: "최종 저장 위치", at: job.drive ? job.drive.folder : job.dest, cloud: job.drive && cloudName(job.drive) },
  ];
  return (
    <dl className={styles.where}>
      <div>
        <dt>백업 파일 양식</dt>
        <dd className={form ? undefined : styles.none}>{form ? <b>{form}</b> : "\u00a0"}</dd>
      </div>
      {lines.map(({ of, label, at, cloud, left }) => (
        <div key={of}>
          <dt>{label}</dt>
          <dd className={at ? undefined : styles.none}>{cloud && <b>{cloud}</b>}<span data-keep title={at}>{at || "\u00a0"}</span>{!!left?.length && <small title={left.join(", ")}>제외할 폴더 {left.length}개</small>}</dd>
          {at && (
            <div className={styles.set}>
              {of === "save" && web ? <a href={web} target="_blank" rel="noopener noreferrer"><Sign of="open" />열기</a>
                : me.opens && may("edit") && !cloud && !(remote && of === "source") && <button type="button" onClick={() => onOpen(of)}><Sign of="folder" />열기</button>}
              <button type="button" onClick={async () => setDone({ of, good: await copy(at) })}><Sign of="copy" /><Steady of={["복사", "복사됨", "실패"]} now={done?.of !== of ? "복사" : done.good ? "복사됨" : "실패"} /></button>
            </div>
          )}
        </div>
      ))}
    </dl>
  );
}
