import { ArchiveLine } from "./Archive";
import { permanentName } from "@/lib/words";
import Tip from "./Tip";
import { block } from "./explain";
import { useState } from "react";
import { tr } from "@/i18n";
import { type Place as Spot, placesOf, titleOf } from "@/lib/places";
import { isAway } from "@/lib/held";
import { alsoOf, cloudName, needsTemp } from "@/lib/steps";
import { storeAt } from "@/lib/lying";
import type { Drive, JobView, Saved, StoreView } from "@/lib/types";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { useWay } from "./folder-names";
import { Kept } from "./Eggs";
import { ExploreAt } from "./Explore";
import { Sign } from "./Icon";
import { CopyTo } from "./Copies";
import Label from "./Label";
import { LineEggs, type Lines } from "./Lying";
import type { Dragged } from "./Dragged";
import Mark from "./Mark";
import CloudAccount from "./CloudAccount";
import { placeAccount, storeAccount } from "./accounts";
import Meter from "./Meter";
import { may, opens } from "./me";
import { formName } from "./Method";
import Move from "./Move";
import PathCopy from "./PathCopy";
import { storeFolder } from "./Shared";
import Takes, { useTakes } from "./Takes";
import StoreRole from "./StoreRole";

export type Place = "source" | "temp" | "save" | "store";

function DrivePath({ drive, ...its }: Omit<Parameters<typeof PathCopy>[0], "at"> & { drive: Drive }) {
  const { job } = its;
  const way = useWay(job.id, drive.folder, drive);
  const path = way && job.status !== "disconnected" && drive.connection === "ok"
    ? [...(way.mine ? [tr("내 드라이브")] : []), ...way.names].join(" / ")
    : "";
  return <PathCopy {...its} at={drive.folder} drive={drive} text={path || drive.folder} />;
}

// Where a backup comes from and where it goes, a line for each, with buttons to open it. A click on a path copies it.
export default function Where({ job, lying, held, row, onOpen, unreadable }: Pick<Dragged, "held" | "row"> & { job: JobView; lying: Lines; unreadable?: string[]; onOpen: (which: Place, at: string) => void }) {
  const [copying, setCopying] = useState<string | null>(null); // the copy store that gets some backups
  const [moving, setMoving] = useState<Spot | null>(null); // the place that gets another folder
  const remote = isAway(job), inStore = (n: number) => (n ? `${n}개` : "");
  const form = formName(job);
  const places = placesOf(job), { box, sizes } = useTakes(job);
  const lines: { key?: string; web?: string; went?: Saved; room?: string; place?: Spot; of: Place; label: string; at?: string; cloud?: string; left?: string[] }[] = [
    remote ? { of: "source", label: "백업할 서버", at: [job.host, job.container, job.remotePath].filter(Boolean).join(" ") || "이 PC" } : { of: "source", label: job.type === "sqlite" ? "원본 파일" : "원본 폴더", at: job.source, room: "source", left: job.type === "folder" ? job.skip : undefined },
    ...alsoOf(job).map((at, i) => ({ of: "source" as const, key: `also${i + 1}`, room: `also${i + 1}`, label: `추가한 폴더 ${i + 1}`, at })),
    ...(needsTemp(job) ? [{ of: "temp" as const, label: "중간 저장 폴더", at: job.tempDir, room: "temp" }] : []),
    ...places.map(({ id, dest, drive }, i) => ({ of: "save" as const, key: id, label: titleOf(job, id), place: places[i], at: drive ? drive.folder : dest, cloud: drive && cloudName(drive), web: drive?.folder.startsWith("https://") ? drive.folder : "", went: places[i].placeOff ? undefined : job.saved?.[id], room: id })),
  ];
  const stores = job.method === "sync" ? [] : (job.stores ?? []).map((one, i): StoreView => ({ ...one, title: permanentName(one.name) || `영구 저장소 ${i + 1}` })), copyTo = stores.find((s) => s.id === copying);
  return (
    <dl ref={box} className={styles.where}>
      <div>
        <dt>백업 파일 양식</dt>
        <dd className={form ? undefined : styles.none}>{form ? <b>{form}</b> : "\u00a0"}</dd>
      </div>
      {lines.map(({ of, key = of, label, at, cloud, left, web, went, room, place }) => (
        <div key={key} {...(of === "save" && at ? row(key) : {})}>
          <dt>{place ? <Label name={label} own={job.called?.[place.id] ?? ""} about="저장 위치 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { place: place.id, called }) : undefined} /> : label}{place?.placeOff && <b>꺼짐</b>}{place && <><small className={styles.kind}>{at ? <ExploreAt className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: place.id }}><Mark drive={place.drive} size={14} /><span>{cloud || "폴더"}</span></ExploreAt> : "\u00a0"}<CloudAccount className={styles.whose} pc={job.pc} drive={place.drive} of={placeAccount(job.id, place.id)} /></small><small><StoreRole shared={!!place.depot?.id} /></small></>}</dt>
          <dd className={at ? undefined : styles.none}><div className={styles.address}>{web && place?.drive && !place.drive.s3 && !unreadable?.includes(key) ? <DrivePath job={job} drive={place.drive} of={placeAccount(job.id, place.id)} shown={{ place: place.id, took: sizes[place.id] }} /> : at ? <PathCopy job={job} at={at} drive={place?.drive} of={place && placeAccount(job.id, place.id)} server={remote && of === "source" && key === of && at !== "이 PC"}
            shown={place ? { place: place.id, took: sizes[place.id] } : remote && key === "source" ? undefined : { folder: key === "source" && job.type === "sqlite" ? at.replace(/(?<=[\\/])[^\\/]*$/, "") : at }} /> : <span>{"\u00a0"}</span>}{(of === "temp" || of === "save") && at && <Takes of={sizes[key]} />}{!!left?.length && <Tip as="small" head={left.join(", ")}>제외할 폴더 {left.length}개</Tip>}{went && <Tip as="small" className={went.ok ? styles.ok : styles.failed} head={went.message || (went.ok ? "저장 완료" : "저장 실패")}>{went.ok ? "저장 완료" : "저장 실패"}</Tip>}</div>{room && <Meter room={job.rooms?.[room]} original={of === "source"} />}{of === "save" && at && <LineEggs job={job} id={key} held={held} lines={lying} count={(n) => (places.length > 1 ? "" : job.keep > 0 && job.method !== "sync" ? `${n} / ${job.keep}개` : `${n}개`)} />}{of === "save" && places.length > 1 && !job.draft && <Kept job={job} id={key} />}</dd>
          {at && (
            <div className={styles.set}>
              {of === "save" && web ? <a href={web} target="_blank" rel="noopener noreferrer"><Sign of="open" />열기</a>
                : opens(job) && may("edit") && !cloud && !(remote && of === "source") && <button type="button" onClick={() => onOpen(of, at)}><Sign of="folder" />열기</button>}
              {place && may("edit") && !job.draft && <button type="button" aria-haspopup="dialog" onClick={() => setMoving(place)}><Sign of="folder" />위치 변경</button>}
            </div>
          )}
        </div>
      ))}
      {stores.map((store) => (
        <div key={store.id} {...row(storeAt(store.id))}>
          <dt><Label name={store.title} own={permanentName(store.name)} about="영구 저장소 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { store: store.id, called }) : undefined} /><small className={styles.kind}>{store.dest ? <ExploreAt className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: storeAt(store.id) }}><Mark size={14} /><span>폴더</span></ExploreAt> : <><Mark size={14} />폴더</>}</small><small><StoreRole copy shared={!!store.depot} /></small></dt>
          <dd><div className={styles.address}>{store.dest ? <PathCopy job={job} at={storeFolder(job, store)} shown={{ place: storeAt(store.id), took: sizes[storeAt(store.id)] }} /> : <span>설정 필요</span>}<Takes of={sizes[storeAt(store.id)]} /></div><Meter room={job.rooms?.[`store ${store.id}`]} never={!store.dest} /><ArchiveLine job={job} id={store.id} /><LineEggs job={job} id={storeAt(store.id)} held={held} lines={lying} count={inStore} /></dd>
          {may("edit") && (
            <div className={styles.set}>
              <button type="button" aria-haspopup="dialog" {...block(!store.dest ? "설정 필요" : !job.log.some((e) => e.ok) && "성공한 백업 없음")} onClick={() => setCopying(store.id)}><Sign of="bring" />백업 파일 가져오기</button>
              {opens(job) && <button type="button" {...block(!store.dest && "설정 필요")} onClick={() => onOpen("store", storeFolder(job, store))}><Sign of="folder" />열기</button>}
            </div>
          )}
        </div>
      ))}
      {job.method !== "sync" && job.cloudStores?.map((store) => (
        <div key={store.id} {...row(storeAt(store.id))}>
          <dt><Label name={store.title} own={permanentName(store.name)} about="영구 저장소 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { store: store.key, called }) : undefined} /><small className={styles.kind}><ExploreAt className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: storeAt(store.id) }}><Mark drive={store.drive} size={14} /><span>{cloudName(store.drive!)}</span></ExploreAt><CloudAccount className={styles.whose} pc={job.pc} drive={store.drive} of={storeAccount(store.id)} /></small><small><StoreRole copy shared={!!store.link} /></small></dt>
          <dd><div className={styles.address}>{store.link && store.lacks === "설정 필요" ? store.lacks : <><DrivePath job={job} drive={store.drive!} of={storeAccount(store.id)} shown={{ place: storeAt(store.id), took: sizes[storeAt(store.id)] }} /><Takes of={sizes[storeAt(store.id)]} /></>}</div><Meter room={store.room} /><ArchiveLine job={job} id={store.key} /><LineEggs job={job} id={storeAt(store.id)} held={held} lines={lying} count={inStore} /></dd>
          {may("edit") && <div className={styles.set}>
            <button type="button" aria-haspopup="dialog" {...block(store.lacks || (!job.log.some((e) => e.ok) && "성공한 백업 없음"))} onClick={() => setCopying(store.id)}><Sign of="bring" />백업 파일 가져오기</button>
          </div>}
          {copying === store.id && <CopyTo job={job} store={store} onClose={() => setCopying(null)} />}
        </div>
      ))}
      {copyTo && <CopyTo job={job} store={copyTo} onClose={() => setCopying(null)} />}
      {moving && <Move job={job} place={places.find((p) => p.id === moving.id) ?? moving} onClose={() => setMoving(null)} />}
    </dl>
  );
}
