import { createElement } from "react";
import { cloudName } from "@/lib/steps";
import type { Drive, RoomView, S3, Way } from "@/lib/types";
import { bytes } from "./format";
import styles from "./Lies.module.css";
import { type Filled, type Path, pathOf, wholeOf } from "./folder-names";
import Mark from "./Mark";
import Tip from "./Tip";

const kindIn = (storage: string): Pick<Drive, "s3"> | undefined => (storage === "folder" ? undefined : storage === "drive" ? {} : { s3: { kind: storage as S3["kind"] } as S3 });

// The way to a folder on one line. What does not fit goes at its start: the last folder is always there.
// Folder names must stay literal even when one happens to be a translated label.
export const Road = ({ path }: { path: Path }) => <span className={styles.path} data-keep><span>{createElement("bdi", null, path.head.replace(/ $/, "\u00a0"))}</span><b>{createElement("bdi", null, path.last)}</b></span>;

// What the title line of a place says while it is folded: what it is, where it is and how much room there is, each beginning at the same spot in every line. `called`: the store it is taken from; account: whose it is, for a cloud.
export default function Lies({ filled, way, called, account, room, note }: { filled?: Filled; way?: Way; called?: string; account?: React.ReactNode; room?: RoomView; note?: React.ReactNode }) {
  const path = filled && pathOf(filled, way), kind = filled && kindIn(filled.storage), name = kind ? cloudName(kind) : "폴더", there = !!filled && (!!kind || !!path);
  const free = room?.free != null && `남은 용량 ${bytes(room.free)}`;
  return (
    <div className={styles.lies} data-noted={note !== undefined || undefined}>
      {there
        ? <Tip inside head={name} sub={path && wholeOf(path)} rows={called ? [["공용 저장소", called]] : undefined} className={styles.where}>
          <span className={styles.kind}><Mark drive={kind} size={18} /><span>{name}</span></span>
          <span className={styles.at}>{(called || account) && <span className={styles.from}>{called && createElement("i", null, called)}{account}</span>}{path && <Road path={path} />}</span>
          {free && <small className={styles.free}>{free}</small>}
        </Tip>
        : <span className={styles.where} />}
      {note && <span className={styles.note}>{note}</span>}
    </div>
  );
}
