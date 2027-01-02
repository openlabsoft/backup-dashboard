import { ArchiveLine } from "./Archive";
import { chained } from "@/lib/chain";
import { permanentName } from "@/lib/words";
import Tip from "./Tip";
import { block } from "./explain";
import { Fragment, useCallback, useRef, useState } from "react";
import { useSwap } from "./swap";
import { isMany, type Place as Spot, placesOf, titleOf } from "@/lib/places";
import { isAway } from "@/lib/held";
import { alsoOf, cloudName, needsTemp } from "@/lib/steps";
import { storeAt } from "@/lib/lying";
import type { JobView, Saved, StoreView } from "@/lib/types";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import DrivePath from "./DrivePath";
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
import { opensIn, Out } from "./OpensIn";
import Move from "./Move";
import PathCopy, { pathMenu } from "./PathCopy";
import { storeFolder } from "./Shared";
import Takes, { ofOriginal, useTakes } from "./Takes";
import StoreRole from "./StoreRole";
import { PRE_NAME } from "@/lib/pre";

export type Place = "source" | "temp" | "save" | "store";
// Only what the backup before a restore needs, for the page of the restores. job: as that backup sees the card; ids: the places that it goes to; title: what the chosen one is called; copy: it lies in a store for copies; head: stands above them; form: instead of them, while another one is chosen (open); change: a button for the first; temp: the same of the folder that it is made in, own: which is not that of the card; none: there is nothing to back up.
type Before = { job: JobView; ids: string[]; title?: string; copy?: boolean; head: React.ReactNode; form?: React.ReactNode; open: boolean; change?: React.ReactNode; temp: Pick<Before, "form" | "open" | "change"> & { own: boolean }; none?: boolean; className: string };

// Where a backup comes from and where it goes, a line for each, with buttons to open it. A click on a path copies it.
const foldable = (name: string, open: boolean, moves: boolean) => ({ "data-out": name, inert: open, "data-off": (open && !moves) || undefined });
export default function Where({ job, lying, held, row, onOpen, unreadable, before }: Partial<Pick<Dragged, "held" | "row">> & { job: JobView; lying?: Lines; before?: Before; unreadable?: string[]; onOpen: (which: Place, at: string) => void }) {
  const [copying, setCopying] = useState<string | null>(null); // the copy store that gets some backups
  const [moving, setMoving] = useState<Spot | null>(null); // the place that gets another folder
  const remote = isAway(job), inStore = (n: number) => (n ? `${n}개` : "");
  const inPlace = (n: number) => (isMany(job) ? "" : job.keep > 0 && job.method !== "sync" ? `${n} / ${job.keep}개` : `${n}개`);
  // How many files there are, below what the store takes up. Until it is known its room is there already, so that nothing moves.
  const counted = (id: string, count: (n: number) => string) => {
    if (!lying) return null;
    const its = lying.by.get(id), told = count(its ? its.total - (its.pre ?? 0) : job.keep || 1);
    return told && <div className={styles.took}><span className={styles.many} data-waits={!its || undefined} aria-hidden={!its || undefined}>{told}</span>{!!its?.pre && <span className={styles.many}>{`${PRE_NAME} ${its.pre}개`}</span>}</div>;
  };
  // What a store or the working folder takes up, below its name. It has its room from the start, too.
  const took = (id: string) => <div className={styles.took}><Takes of={sizes[id]} /></div>;
  const form = formName(job);
  const places = placesOf(job), { box, sizes } = useTakes(job), dl = useRef<HTMLDListElement>(null), card = `${job.pc ?? ""} ${job.id}`, shown = before ? `${before.ids.join()} ${needsTemp(before.job)}` : "";
  const both = useCallback((its: HTMLDListElement | null) => { dl.current = its; box(its); }, [box]);
  const moves = useSwap(dl, "save", !!before?.open, shown, card), movesTemp = useSwap(dl, "temp", !!before?.temp.open, "", card);
  const lines: { key?: string; web?: string; went?: Saved; room?: string; place?: Spot; of: Place; label: string; at?: string; cloud?: string; left?: string[] }[] = [
    remote ? { of: "source", label: "백업할 서버", at: [job.host, job.container, job.remotePath].filter(Boolean).join(" ") || "이 PC" } : { of: "source", label: job.type === "sqlite" ? "원본 파일" : "원본 폴더", at: job.source, room: "source", left: job.type === "folder" ? job.skip : undefined },
    ...alsoOf(job).map((at, i) => ({ of: "source" as const, key: `also${i + 1}`, room: `also${i + 1}`, label: `추가한 폴더 ${i + 1}`, at })),
    ...(needsTemp(before?.job ?? job) ? [{ of: "temp" as const, label: "중간 저장 폴더", at: (before?.job ?? job).tempDir, room: before && job.preTemps && (job.preTemp || !needsTemp(job)) ? "preTemp" : "temp" }] : []),
    ...places.flatMap(({ id, dest, drive }, i) => before && !before.ids.includes(id) ? [] : ({ of: "save" as const, key: id, label: before?.title ?? titleOf(job, id), place: places[i], at: drive ? drive.folder : dest, cloud: drive && cloudName(drive), web: drive?.folder.startsWith("https://") ? drive.folder : "", went: before || places[i].placeOff ? undefined : job.saved?.[id], room: id })),
  ];
  const stores = before || job.method === "sync" ? [] : (job.stores ?? []).map((one, i): StoreView => ({ ...one, title: permanentName(one.name) || `영구 저장소 ${i + 1}` })), copyTo = stores.find((s) => s.id === copying);
  return (
    <dl ref={both} data-box={before && ""} className={before ? `${styles.where} ${before.className}` : styles.where}>
      {!before && <div>
        <dt>백업 파일 양식</dt>
        <dd className={form ? undefined : styles.none}>{form ? <><b>{form}</b>{chained(job) && <b>바뀐 파일만</b>}</> : "\u00a0"}</dd>
      </div>}
      {lines.map(({ of, key = of, label, at, cloud, left, web, went, room, place }) => <Fragment key={key}>
        {place && place.id === before?.ids[0] && <>{before.head}{(before.open || moves) && before.form}</>}
        {before && of === "temp" && (before.temp.open || movesTemp) && before.temp.form}
        <div {...(of === "save" && at ? row?.(key) : {})} {...(before && (place ? foldable("save", before.open, moves) : of === "temp" && foldable("temp", before.temp.open, movesTemp)))}>
          <dt>{place && !before ? <div className={styles.named}><Label name={label} own={job.called?.[place.id] ?? ""} about="저장 위치 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { place: place.id, called }) : undefined} /></div> : label}{of === "temp" && at && took(room!)}{of === "source" && at && !remote && job.type !== "sqlite" && <div className={styles.took}><Takes of={ofOriginal(job.rooms?.[room!])} sub={job.skip?.length ? "하위 폴더 포함, 제외할 폴더는 뺌" : undefined} /></div>}{place?.placeOff && !place.aside && <b>꺼짐</b>}{place && <><small className={styles.kind} onContextMenu={pathMenu}>{at ? <ExploreAt className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: place.id }}><Mark drive={place.drive} size={14} /><span>{cloud || "폴더"}</span></ExploreAt> : "\u00a0"}<CloudAccount className={styles.whose} pc={job.pc} drive={place.drive} of={placeAccount(job.id, place.id)} /></small><small><StoreRole copy={before?.copy} shared={!!place.depot?.id} /></small>{at && took(place.id)}{at && counted(key, place.aside ? () => "" : inPlace)}</>}</dt>
          <dd className={at ? undefined : styles.none}><div className={styles.address}>{web && place?.drive && !place.drive.s3 && !unreadable?.includes(key) ? <DrivePath job={job} drive={place.drive} of={placeAccount(job.id, place.id)} shown={{ place: place.id, took: sizes[place.id] }} /> : at ? <PathCopy job={job} at={at} drive={place?.drive} of={place && placeAccount(job.id, place.id)} server={remote && of === "source" && key === of && at !== "이 PC"}
            shown={place ? { place: place.id, took: sizes[place.id] } : remote && key === "source" ? undefined : { folder: key === "source" && job.type === "sqlite" ? at.replace(/(?<=[\\/])[^\\/]*$/, "") : at }} /> : <span>{"\u00a0"}</span>}{before?.none && of === "source" && <small>없어서 건너뜀</small>}{before?.temp.own && of === "temp" && <small>이 백업에만 사용</small>}{!!left?.length && <Tip as="small" head={left.join(", ")}>제외할 폴더 {left.length}개</Tip>}{went && <Tip as="small" className={went.ok ? styles.ok : styles.failed} head={went.message || (went.ok ? "저장 완료" : "저장 실패")}>{went.ok ? "저장 완료" : "저장 실패"}</Tip>}</div>{room && <Meter room={job.rooms?.[room]} />}{of === "save" && <div className={styles.lower}>{at && lying && <LineEggs job={job} id={key} held={held} lines={lying} />}{(before || isMany(job) || place?.aside) && !job.draft && <Kept job={job} id={key} apart={!!before && place?.aside} bare={!!before} />}</div>}</dd>
          {at && (
            <div className={styles.set}>
              {of === "save" && web ? <a href={web} target="_blank" rel="noopener noreferrer"><Mark drive={place?.drive} size={15} />{opensIn(place?.drive)}<Out /></a>
                : opens(job) && may("edit") && !cloud && !(remote && of === "source") && <button type="button" onClick={() => onOpen(of, at)}><Sign of="folder" />{opensIn()}</button>}
              {before ? (of === "temp" ? before.temp.change : place?.id === before.ids[0] && before.change) : place && may("edit") && !job.draft && <button type="button" aria-haspopup="dialog" onClick={() => setMoving(place)}><Sign of="folder" />위치 변경</button>}
            </div>
          )}
        </div>
      </Fragment>)}
      {stores.map((store) => (
        <div key={store.id} {...row?.(storeAt(store.id))}>
          <dt><div className={styles.named}><Label name={store.title} own={permanentName(store.name)} about="영구 저장소 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { store: store.id, called }) : undefined} /></div><small className={styles.kind} onContextMenu={pathMenu}>{store.dest ? <ExploreAt className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: storeAt(store.id) }}><Mark size={14} /><span>폴더</span></ExploreAt> : <><Mark size={14} />폴더</>}</small><small><StoreRole copy shared={!!store.depot} /></small>{store.dest && took(storeAt(store.id))}{counted(storeAt(store.id), inStore)}</dt>
          <dd><div className={styles.address}>{store.dest ? <PathCopy job={job} at={storeFolder(job, store)} shown={{ place: storeAt(store.id), took: sizes[storeAt(store.id)] }} /> : <span>설정 필요</span>}</div><Meter room={job.rooms?.[`store ${store.id}`]} never={!store.dest} /><div className={styles.lower}><ArchiveLine job={job} id={store.id} />{lying && <LineEggs job={job} id={storeAt(store.id)} held={held} lines={lying} />}</div></dd>
          {may("edit") && (
            <div className={styles.set}>
              <button type="button" aria-haspopup="dialog" {...block(!store.dest ? "설정 필요" : !job.log.some((e) => e.ok) && "성공한 백업 없음")} onClick={() => setCopying(store.id)}><Sign of="bring" />백업 파일 가져오기</button>
              {opens(job) && <button type="button" {...block(!store.dest && "설정 필요")} onClick={() => onOpen("store", storeFolder(job, store))}><Sign of="folder" />{opensIn()}</button>}
            </div>
          )}
        </div>
      ))}
      {!before && job.method !== "sync" && job.cloudStores?.map((store) => (
        <div key={store.id} {...row?.(storeAt(store.id))}>
          <dt><div className={styles.named}><Label name={store.title} own={permanentName(store.name)} about="영구 저장소 이름 변경" onKeep={may("edit") ? (called) => ask(`/api/jobs/${job.id}`, "PUT", { store: store.key, called }) : undefined} /></div><small className={styles.kind} onContextMenu={pathMenu}><ExploreAt className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: storeAt(store.id) }}><Mark drive={store.drive} size={14} /><span>{cloudName(store.drive!)}</span></ExploreAt><CloudAccount className={styles.whose} pc={job.pc} drive={store.drive} of={storeAccount(store.id)} /></small><small><StoreRole copy shared={!!store.link} /></small>{!(store.link && store.lacks === "설정 필요") && took(storeAt(store.id))}{counted(storeAt(store.id), inStore)}</dt>
          <dd><div className={styles.address}>{store.link && store.lacks === "설정 필요" ? store.lacks : <DrivePath job={job} drive={store.drive!} of={storeAccount(store.id)} shown={{ place: storeAt(store.id), took: sizes[storeAt(store.id)] }} />}</div><Meter room={store.room} /><div className={styles.lower}><ArchiveLine job={job} id={store.key} />{lying && <LineEggs job={job} id={storeAt(store.id)} held={held} lines={lying} />}</div></dd>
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
