import { useEffect, useState } from "react";
import { type Place as Spot, placesOf, titleOf } from "@/lib/places";
import { isAway } from "@/lib/held";
import { alsoOf, cloudName, needsTemp } from "@/lib/steps";
import type { JobView, Saved } from "@/lib/types";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { copy } from "./copy";
import { Kept } from "./Eggs";
import { Sign } from "./Icon";
import Label from "./Label";
import Meter from "./Meter";
import { may, opens } from "./me";
import { formName } from "./Method";
import Move from "./Move";
import Steady from "./Steady";

export type Place = "source" | "temp" | "save";

// Where a backup comes from and where it goes, a line for each, with buttons to open it and to copy its address.
export default function Where({ job, onOpen }: { job: JobView; onOpen: (which: Place, at: string) => void }) {
  const [done, setDone] = useState<{ of: string; good: boolean } | null>(null);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), 2500);
    return () => clearTimeout(timer);
  }, [done]);
  const [moving, setMoving] = useState<Spot | null>(null); // the place that gets another folder
  const remote = isAway(job);
  const form = formName(job);
  const places = placesOf(job);
  const lines: { key?: string; web?: string; went?: Saved; room?: string; place?: Spot; of: Place; label: string; at?: string; cloud?: string; left?: string[] }[] = [
    remote ? { of: "source", label: "백업할 서버", at: [job.host, job.container, job.remotePath].filter(Boolean).join(" ") || "이 PC" } : { of: "source", label: job.type === "sqlite" ? "원본 파일" : "원본 폴더", at: job.source, room: "source", left: job.type === "folder" ? job.skip : undefined },
    ...alsoOf(job).map((at, i) => ({ of: "source" as const, key: `also${i + 1}`, room: `also${i + 1}`, label: `추가한 폴더 ${i + 1}`, at })),
    ...(needsTemp(job) ? [{ of: "temp" as const, label: "중간 저장 폴더", at: job.tempDir, room: "temp" }] : []),
    ...places.map(({ id, dest, drive }, i) => ({ of: "save" as const, key: id, label: titleOf(job, id), place: places[i], at: drive ? drive.folder : dest, cloud: drive && cloudName(drive), web: drive?.folder.startsWith("https://") ? drive.folder : "", went: job.saved?.[id], room: id })),
  ];
  return (
    <dl className={styles.where}>
      <div>
        <dt>백업 파일 양식</dt>
        <dd className={form ? undefined : styles.none}>{form ? <b>{form}</b> : "\u00a0"}</dd>
      </div>
      {lines.map(({ of, key = of, label, at, cloud, left, web, went, room, place }) => (
        <div key={key}>
          <dt>{place ? <Label name={label} own={job.called?.[place.id] ?? ""} about="저장 위치 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { place: place.id, called }) : undefined} /> : label}{place && (cloud || at) && <b>{cloud || "폴더"}</b>}</dt>
          <dd className={at ? undefined : styles.none}><div className={styles.address}><span data-keep title={at}>{at || "\u00a0"}</span>{!!left?.length && <small title={left.join(", ")}>제외할 폴더 {left.length}개</small>}{went && <small className={went.ok ? styles.ok : styles.failed} title={went.message}>{went.ok ? "저장 완료" : "저장 실패"}</small>}</div>{room && <Meter room={job.rooms?.[room]} original={of === "source"} />}{of === "save" && places.length > 1 && !job.draft && <Kept job={job} id={key} />}</dd>
          {at && (
            <div className={styles.set}>
              {of === "save" && web ? <a href={web} target="_blank" rel="noopener noreferrer"><Sign of="open" />열기</a>
                : opens(job) && may("edit") && !cloud && !(remote && of === "source") && <button type="button" onClick={() => onOpen(of, at)}><Sign of="folder" />열기</button>}
              {place && !cloud && may("edit") && !job.draft && <button type="button" aria-haspopup="dialog" onClick={() => setMoving(place)}><Sign of="folder" />위치 변경</button>}
              <button type="button" onClick={async () => setDone({ of: key, good: await copy(at) })}><Sign of="copy" /><Steady of={["복사", "복사됨", "실패"]} now={done?.of !== key ? "복사" : done.good ? "복사됨" : "실패"} /></button>
            </div>
          )}
        </div>
      ))}
      {moving && <Move job={job} place={places.find((p) => p.id === moving.id) ?? moving} onClose={() => setMoving(null)} />}
    </dl>
  );
}
