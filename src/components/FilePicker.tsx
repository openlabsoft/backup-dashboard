import { isPre, PRE_NAME } from "@/lib/pre";
import type { DrillReady, JobView } from "@/lib/types";
import { useMemo, useState } from "react";
import { Paged, type Choice } from "./CardPicker";
import styles from "./CardPicker.module.css";
import look from "./FilePicker.module.css";
import FolderPicker, { Called } from "./FolderPicker";
import { bytes, time } from "./format";
import { Sign } from "./Icon";
import Mark from "./Mark";
import { storeOfPlace } from "./store-of-place";

export type PickedFile = { at: string; place: string; name: string }; // which backup, and which of its copies
type Files = DrillReady["files"];
// What a file is called in a store: it can have another name in each.
export const nameAt = (file?: Files[number], place = "") => file && (file.names?.[place] ?? file.name);
export const fileKey = ({ at, place }: Pick<PickedFile, "at" | "place">) => `${place} ${at}`;

// A day however it is written: the numbers alone, each with two digits.
const two = (n: number) => String(n).padStart(2, "0");
const digitsOf = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}${[d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].map(two).join("")}`; };
const DAY = /^[\d\s./:\-년월일시분]+$/;
function finds(word: string) {
  const text = word.trim().toLowerCase(), day = DAY.test(text) ? (text.match(/\d+/g) ?? []).map((one) => one.padStart(2, "0")).join("") : "";
  return (name: string, at: string, shown: string) => name.toLowerCase().includes(text) || shown.toLowerCase().includes(text) || !!day && digitsOf(at).includes(day);
}

// Chooses a backup file together with the store that it is taken from. On the left the folders are checked whose files are listed, on the right is the file: one line for each folder it lies in.
// only: the store of the one file that this is about. when: how its time is written.
// any: what is said for the newest one, anyFile: its name, and latest: where that is taken from; without it a file has to be chosen. where: the store in the words of a record, for one that is not known by its id. no: why nothing can be chosen now.
type Props = { job?: JobView; files: Files; any?: string; anyFile?: string; latest?: string; where?: string; only?: string; value: string; no?: string | false; when?: (iso: string) => string; className?: string; onPick: (file: PickedFile | null) => void };
type Row = Choice & PickedFile & { pre: boolean; file: string };
const Newest = () => <i className={look.newest}>최신</i>;
export default function FilePicker({ job, files: given, any, anyFile, latest, where, only, value, no, when = time, className = "", onPick }: Props) {
  const [word, setWord] = useState(""), [off, setOff] = useState<string[]>([]), [moved, setMoved] = useState(false); // moved: the file was chosen because of the folders
  const [files, setFiles] = useState(given); // while it is looked up anew, what was there stays
  if (given.length && given !== files) setFiles(given);
  const rows = useMemo(() => !job ? [] : files.flatMap((f) => f.places.filter((place) => !only || place === only).map((place): Row => {
    const pre = isPre(f.name);
    return { id: fileKey({ at: f.at, place }), at: f.at, place, pre, file: nameAt(f, place)!, name: when(f.at), ...(pre && { group: PRE_NAME }) };
  })).sort((a, b) => Number(a.pre) - Number(b.pre)), [job, files, when, only]);
  const top = rows.find((row) => !row.pre)?.at, sizeOf = (at?: string) => { const size = files.find((f) => f.at === at)?.size; return size ? bytes(size) : ""; };
  const newest = latest && anyFile ? rows.find((row) => row.place === latest && row.file === anyFile) : undefined, auto = any !== undefined && newest?.at === top ? newest : undefined;
  const chosen = value ? rows.find((row) => row.id === value) : newest, place = chosen?.place ?? (value ? undefined : latest), size = sizeOf(chosen?.at);
  const name = chosen ? chosen.name : value ? "" : any ?? "", called = chosen ? chosen.file : value ? undefined : anyFile;
  const places = [...new Set(rows.map((row) => row.place))], gone = off.filter((one) => places.includes(one)), text = word.trim();
  const good = text ? finds(text) : undefined;
  const listed = rows.filter((row) => !gone.includes(row.place) && (!good || good(row.file, row.at, row.name) || (row.pre && PRE_NAME.includes(text)))).map((row) => ({ ...row, icon: <Mark drive={storeOfPlace(job!, row.place)?.drive} size={18} />, more: <>{row.at === top && <Newest />}<Called job={job!} place={row.place} /><span className={look.called} dir="auto" data-keep title={row.file}>{row.file}</span><small>{sizeOf(row.at)}</small></> }));
  const pick = (row?: Row) => onPick(row ? { at: row.at, place: row.place, name: row.file } : null);
  // The chosen file is always one of a checked folder.
  const turn = (next: string[]) => {
    setOff(next);
    if (!next.length && moved && any !== undefined) { setMoved(false); pick(); return; }
    if (!moved && !(place && next.includes(place))) return;
    const left = rows.filter((row) => !next.includes(row.place)), best = left.find((row) => !row.pre) ?? left[0];
    setMoved(true);
    if (best && best.id !== chosen?.id) pick(best);
  };
  return <>
    {!only && <div><small>저장 위치</small>
      <FolderPicker job={job} folders={places.map((place) => ({ place, count: rows.filter((row) => row.place === place).length }))} off={gone} stay={place} no={no} onOff={turn} />
    </div>}
    <label><small>백업 파일</small>
      <span className={`${styles.field} ${look.file} ${className}`}>
        <span className={styles.caption} aria-hidden="true">
          <span><bdi>{name}</bdi>{!!chosen && chosen.at === top && <Newest />}{size && <small>{size}</small>}</span>
          <span>
            {job && place ? <><Mark drive={storeOfPlace(job, place)?.drive} size={16} /><Called job={job} place={place} /></> : !value && where && <span className={look.store}><bdi data-keep title={where}>{where}</bdi></span>}
            {called && <span className={look.called} dir="auto" data-keep title={called}>{called}</span>}
          </span>
        </span>
        <Paged label="백업 파일" least={880} cards={listed} title={[name, called].filter(Boolean).join(" ")} quiet no={no} value={chosen?.id ?? value} most={rows.length} filter={`${gone.join()}\n${word}`} none={rows.length ? "찾는 백업 파일 없음" : undefined} onOpen={() => setWord("")}
          top={rows.length > 1 && <div className={look.top}>
            <label className={look.find}><Sign of="search" /><input type="search" value={word} placeholder="이름이나 날짜 찾기" aria-label="이름이나 날짜 찾기" onChange={(e) => setWord(e.target.value)} /></label>
          </div>}
          onPick={(id) => { setMoved(false); pick(auto?.id === id ? undefined : rows.find((one) => one.id === id)); }} />
      </span>
    </label>
  </>;
}
