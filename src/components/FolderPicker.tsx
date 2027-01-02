import type { JobView } from "@/lib/types";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { placeAccount } from "./accounts";
import { keepUnder } from "./CardPicker";
import styles from "./CardPicker.module.css";
import CloudAccount from "./CloudAccount";
import { explain } from "./explain";
import look from "./FilePicker.module.css";
import Mark from "./Mark";
import { storeOfPlace } from "./store-of-place";

// The name of a store. One without a name is called by its path: of that the end is what counts.
export function Called({ job, place }: { job: JobView; place: string }) {
  const store = storeOfPlace(job, place);
  return store ? <span className={look.store} data-path={store.name === store.dest || undefined} title={[...new Set([store.name, store.dest])].filter(Boolean).join("\n")}><bdi data-keep>{store.name === store.dest ? <bdi dir="ltr">{store.name}</bdi> : store.name}</bdi>{store.nth && <em>{`저장 위치 ${store.nth}`}</em>}</span> : <span className={look.store} />;
}

// Chooses the folders whose backup files are listed, by a check for each. At least one stays checked.
// off: those that are not; stay: the one that stays when all are taken away; no: why nothing can be chosen now.
type Props = { job?: JobView; folders: { place: string; count: number }[]; off: string[]; stay?: string; no?: string | false; onOff: (off: string[]) => void };
export default function FolderPicker({ job, folders, off, stay, no, onOff }: Props) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false);
  useLayoutEffect(() => open ? keepUnder(trigger.current!, menu.current!, 680) : undefined, [open, folders.length]);
  const all = folders.map((one) => one.place), on = all.filter((place) => !off.includes(place)), few = "폴더를 하나 이상 선택";
  const every = (at: HTMLElement) => {
    if (no) return explain(at, no);
    if (on.length < all.length) return onOff([]);
    if (all.length < 2) return explain(at, few);
    const keep = stay && all.includes(stay) ? stay : all[0];
    onOff(all.filter((place) => place !== keep));
  };
  const tick = (at: HTMLElement, place: string) => {
    if (off.includes(place)) onOff(off.filter((one) => one !== place));
    else if (on.length < 2) explain(at, few);
    else onOff([...off, place]);
  };
  const count = all.length ? `${all.length}곳 중 ${on.length}곳 표시` : "";
  return (
    <span className={`${styles.field} ${look.folders}`}>
      <input type="checkbox" aria-label="전체 폴더 선택" checked={!!all.length && on.length === all.length} ref={(box) => { if (box) box.indeterminate = on.length > 0 && on.length < all.length; }} onChange={(e) => every(e.currentTarget)} />
      <b aria-hidden="true">전체 폴더 선택</b><span id={`${id}-count`}>{count}</span>
      <button type="button" className={styles.trigger} ref={trigger} aria-label="저장 위치" aria-describedby={`${id}-count`} aria-expanded={open} popoverTarget={no && !open ? undefined : id} onClick={no && !open ? (e) => explain(e.currentTarget, no) : undefined} />
      <div id={id} ref={menu} popover="auto" className={`${styles.menu} ${look.places}`} role="group" aria-label="저장 위치" onToggle={(e) => setOpen(e.newState === "open")}>
        {open && job && folders.map(({ place, count }) => {
          const store = storeOfPlace(job, place);
          return <label key={place}>
            <input type="checkbox" checked={!off.includes(place)} onChange={(e) => tick(e.currentTarget, place)} />
            <Mark drive={store?.drive} size={18} /><Called job={job} place={place} />
            {store?.drive ? <CloudAccount bucket pc={job.pc} drive={store.drive} of={placeAccount(job.id, store.id)} /> : store && store.name !== store.dest ? <span data-keep title={store.dest}>{store.dest}</span> : <span />}
            <small>{`${count}개`}</small>
          </label>;
        })}
      </div>
    </span>
  );
}
