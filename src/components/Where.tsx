import { permanentName } from "@/lib/words";
import Tip from "./Tip";
import { block } from "./explain";
import { useEffect, useState } from "react";
import { tr } from "@/i18n";
import { type Place as Spot, placesOf, titleOf } from "@/lib/places";
import { isAway } from "@/lib/held";
import { alsoOf, cloudName, needsTemp } from "@/lib/steps";
import type { Drive, JobView, Saved, StoreView } from "@/lib/types";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { copy } from "./copy";
import { useWay } from "./folder-names";
import { Kept } from "./Eggs";
import { Sign } from "./Icon";
import { CopyTo } from "./Copies";
import Label from "./Label";
import Meter from "./Meter";
import { may, opens } from "./me";
import { formName } from "./Method";
import Move from "./Move";
import { storeFolder } from "./Shared";
import Steady from "./Steady";

export type Place = "source" | "temp" | "save" | "store";

function DrivePath({ job, drive }: { job: JobView; drive: Drive }) {
  const way = useWay(job.id, drive.folder, drive);
  const path = way && job.status !== "disconnected" && drive.connection === "ok"
    ? [...(way.mine ? [tr("내 드라이브")] : []), ...way.names].join(" / ")
    : "";
  return <span data-keep title={path || drive.folder}>{path || drive.folder}</span>;
}

// Where a backup comes from and where it goes, a line for each, with buttons to open it and to copy its address.
export default function Where({ job, onOpen, unreadable }: { job: JobView; unreadable?: string[]; onOpen: (which: Place, at: string) => void }) {
  const [done, setDone] = useState<{ of: string; good: boolean } | null>(null);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), 2500);
    return () => clearTimeout(timer);
  }, [done]);
  const [copying, setCopying] = useState<string | null>(null); // the copy store that gets some backups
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
  const stores = job.method === "sync" ? [] : (job.stores ?? []).map((one, i): StoreView => ({ ...one, title: permanentName(one.name) || `영구 저장소 ${i + 1}` })), copyTo = stores.find((s) => s.id === copying);
  return (
    <dl className={styles.where}>
      <div>
        <dt>백업 파일 양식</dt>
        <dd className={form ? undefined : styles.none}>{form ? <b>{form}</b> : "\u00a0"}</dd>
      </div>
      {lines.map(({ of, key = of, label, at, cloud, left, web, went, room, place }) => (
        <div key={key}>
          <dt>{place ? <Label name={label} own={job.called?.[place.id] ?? ""} about="저장 위치 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { place: place.id, called }) : undefined} /> : label}{place && (cloud || at) && <b>{cloud || "폴더"}</b>}{place?.depot?.id && <b>{/^백업 저장소 \d+$/.test(place.depot.name ?? "") ? `공용 ${place.depot.name}` : `공용 백업 저장소 ${place.depot.name ?? ""}`}</b>}</dt>
          <dd className={at ? undefined : styles.none}><div className={styles.address}>{web && place?.drive && !place.drive.s3 && !unreadable?.includes(key) ? <DrivePath job={job} drive={place.drive} /> : <span data-keep title={at}>{at || "\u00a0"}</span>}{!!left?.length && <Tip as="small" head={left.join(", ")}>제외할 폴더 {left.length}개</Tip>}{went && <Tip as="small" className={went.ok ? styles.ok : styles.failed} head={went.message || (went.ok ? "저장 완료" : "저장 실패")}>{went.ok ? "저장 완료" : "저장 실패"}</Tip>}</div>{room && <Meter room={job.rooms?.[room]} original={of === "source"} />}{of === "save" && places.length > 1 && !job.draft && <Kept job={job} id={key} />}</dd>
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
      {stores.map((store) => (
        <div key={store.id}>
          <dt><Label name={store.title} own={permanentName(store.name)} about="영구 저장소 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { store: store.id, called }) : undefined} /><b>폴더</b>{store.depot && <b>{/^영구 저장소 \d+$/.test(permanentName(store.depot.name ?? "")) ? `공용 ${permanentName(store.depot.name ?? "")}` : `공용 영구 저장소 ${store.depot.name ?? ""}`}</b>}</dt>
          <dd><div className={styles.address}><span data-keep title={storeFolder(job, store)}>{storeFolder(job, store)}</span></div><Meter room={job.rooms?.[`store ${store.id}`]} /></dd>
          {may("edit") && (
            <div className={styles.set}>
              <button type="button" aria-haspopup="dialog" {...block(!job.log.some((e) => e.ok) && "성공한 백업 없음")} onClick={() => setCopying(store.id)}><Sign of="copy" />파일 복사</button>
              {opens(job) && <button type="button" onClick={() => onOpen("store", storeFolder(job, store))}><Sign of="folder" />열기</button>}
            </div>
          )}
        </div>
      ))}
      {copyTo && <CopyTo job={job} store={copyTo} onClose={() => setCopying(null)} />}
      {moving && <Move job={job} place={places.find((p) => p.id === moving.id) ?? moving} onClose={() => setMoving(null)} />}
    </dl>
  );
}
