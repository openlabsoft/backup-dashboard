import type { Drive, JobView, RoomView, Took } from "@/lib/types";
import { placeAccount } from "./accounts";
import DrivePath from "./DrivePath";
import { bytes } from "./format";
import { Sign } from "./Icon";
import Mark from "./Mark";
import { opensIn } from "./OpensIn";
import PathCopy from "./PathCopy";
import own from "./RestoreTab.module.css";
import Tip from "./Tip";

// A folder in one thin line: what it is, where, how full its drive is, and a button to open it. The path and its menu are those of a card.
// made: what a name ends with that is made for this; it is always to be seen.
// yet: there is no such folder so far, so there is nothing to open or copy.
// bad: why it cannot be this one, told right below it.
// more: another one of what the line above is. The two are one group, and its name is seen only once.
// place: a place of the card; called: the store for all that it lies in; need: how much room is wanted there.
type Props = { job: JobView; name: string; at: string; made?: string; yet?: boolean; bad?: string; more?: boolean; note?: string; place?: string; drive?: Drive; called?: string; room?: Pick<RoomView, "total" | "free">; took?: Took; need?: number; onOpen?: () => void; children?: React.ReactNode };
export default function FolderLine({ job, name, at, made, yet, bad, more, note, place, drive, called, room, took, need, onOpen, children }: Props) {
  const web = drive?.folder.startsWith("https://") ? drive.folder : "", { total, free } = room ?? {}, full = total ? 1 - free! / total : 0, short = need !== undefined && free != null && free < need;
  const size = free == null ? "" : `남은 용량 ${bytes(free)}`, of = place ? placeAccount(job.id, place) : undefined, shown = place ? { place, took } : { folder: at };
  const road = made ? <><span>{at.slice(0, -made.length)}</span><i>{made}</i></> : undefined;
  return (
    <div className={own.folder} data-more={more || undefined}>
      <b>{name}</b>
      <div className={own.path}><Mark drive={drive} size={16} />{called && <em data-keep>{called}</em>}
        {web && !drive!.s3 ? <DrivePath job={job} drive={drive!} of={of} shown={shown} className={own.road} /> : yet ? <span data-keep title={at} className={own.made}>{road ?? at}</span>
          : <PathCopy job={job} at={at} drive={drive} of={of} shown={shown} className={made ? `${own.road} ${own.made}` : own.road}>{road}</PathCopy>}{note && <small>{note}</small>}</div>
      <span className={own.room} data-short={short || undefined}>{size && <>{!!total && <span aria-hidden="true"><i style={{ inlineSize: `${Math.max(1, full * 100)}%` }} /></span>}
        <Tip as="small" head={total ? `${size} / 전체 ${bytes(total)}` : size} sub={need !== undefined ? `필요한 용량 ${bytes(need)}` : undefined}>{size}</Tip></>}</span>
      <div className={own.acts}>{web ? <a href={web} target="_blank" rel="noopener noreferrer" title={opensIn(drive)}><Sign of="open" />열기</a> : onOpen && !drive && <button type="button" title={opensIn()} aria-label={opensIn()} onClick={onOpen}><Sign of="folder" />열기</button>}{children}</div>
      {bad && <p className={own.why} role="alert"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.4v.1" /></svg>{bad}</p>}
    </div>
  );
}