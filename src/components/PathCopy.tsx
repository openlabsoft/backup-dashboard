import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/i18n";
import { cloudName } from "@/lib/steps";
import type { Drive, JobView, Took } from "@/lib/types";
import { tellsAccount, UNKNOWN, useAccounts } from "./accounts";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import { explain, explainText } from "./explain";
import { fileLink, openExplorer, spotLink } from "./explorer/link";
import Menu from "./explorer/Menu";
import { Sign } from "./Icon";
import { may, pcNameOf } from "./me";

// Where a copied path belongs: a name with "PC" in it says so already.
const onPc = (name: string) => (name === "이 PC" ? tr(name) : /PC$|(?:^|[^\p{L}\p{N}])PC(?![\p{L}\p{N}])/iu.test(name) || /^PC\d/i.test(name) ? name : name + " PC");

// Where the explorer shows it: the folder of the card in one of its stores, or any other folder of that PC, for which one has to be allowed to edit. took, or else `folder`, tells whether it is there.
type Shown = { place: string; name?: string; took?: Took; folder?: string } | { place?: undefined; folder: string };
type Box = { left: number; right: number; top: number; bottom: number };
function PathMenu({ job: { id, pc = "" }, shown, at, onCopy, onClose }: { job: JobView; shown?: Shown; at: Box; onCopy: () => void; onClose: () => void }) {
  const { place, folder = "" } = shown ?? {}, name = shown?.place !== undefined ? shown.name : undefined, [wrong, setWrong] = useState(""), asks = !!folder && may("edit");
  useEffect(() => {
    if (!asks) return;
    let left = false;
    ask("/api/explore/list", "POST", { path: folder }, pc).catch((e: Error) => { if (!left && !e.message.startsWith("Cannot ")) setWrong(e.message); }); // one with an older version is told in the explorer
    return () => { left = true; };
  }, [asks, folder, pc]);
  const no = !shown ? "서버 주소입니다" : shown.place !== undefined && shown.took?.state === "none" ? "폴더가 없음" : wrong || (place !== undefined || asks ? "" : "권한 없음");
  return <Menu at={at} label={tr("경로")} onClose={onClose} items={[
    { id: "see", text: "파일 탐색기에서 보기", sign: <Sign of="folder" />, no, act: () => openExplorer(place !== undefined ? fileLink({ pc, job: id, place, name }) : spotLink({ kind: "folder", pc, path: folder })) },
    { id: "copy", text: "경로 복사", sign: <Sign of="copy" />, act: onCopy },
  ]} />;
}

// A path in the lines of a card. A click copies it, and the bubble tells of which PC or cloud it is. at: what is copied; text: what is written, as the names of the folders in Google Drive. of: which store the cloud is, see accounts.ts. server: an address of a server instead. The right button opens a menu; shown: what the explorer shows then.
export default function PathCopy({ job, at, drive, of = "", shown, server = false, text = at, className = styles.copies, children = text }: { job: JobView; shown?: Shown; at: string; drive?: Drive; of?: string; server?: boolean; text?: string; className?: string; children?: ReactNode }) {
  const { pc = "" } = job, mail = useAccounts([pc])(pc, of), [menu, setMenu] = useState<{ at: Box; on: HTMLElement } | null>(null);
  const take = async (on: HTMLElement) => {
    if (!await copy(at)) return explain(on, "복사 실패", 1500, undefined, true);
    const whose = server ? tr("서버 주소입니다") : tr("{0}입니다").replace("{0}", () => (drive ? tr(cloudName(drive)) : onPc(pcNameOf(pc))));
    explainText(on, [tr("경로 복사됨"), whose, ...(tellsAccount(drive) && mail && mail !== UNKNOWN ? [mail] : [])].join("\n"), 2500, 420);
  };
  function open(e: React.MouseEvent<HTMLElement>) {
    if (getSelection()?.isCollapsed === false) return; // the browser has its own menu for a part that was selected
    e.preventDefault();
    const { left, bottom } = e.currentTarget.getBoundingClientRect(), x = e.clientX || left, y = e.clientY || bottom;
    setMenu({ at: { left: x, right: x, top: y, bottom: y }, on: e.currentTarget });
  }
  return <>
    <span data-keep role="button" aria-haspopup="menu" onContextMenu={open} tabIndex={0} className={className} title={text} aria-label={`${text}, ${tr("경로 복사")}`}
      onClick={(e) => { if (getSelection()?.isCollapsed !== false) void take(e.currentTarget); /* a part of it was selected otherwise */ }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) void take(e.currentTarget); } }}>{children}</span>
    {menu && createPortal(<PathMenu job={job} shown={shown} at={menu.at} onCopy={() => void take(menu.on)} onClose={() => setMenu(null)} />, menu.on.closest("dialog") ?? document.body)}
  </>;
}
