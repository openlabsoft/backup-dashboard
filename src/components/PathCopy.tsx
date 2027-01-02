import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/i18n";
import { hasLink } from "@/lib/cloud-link";
import type { ExploreFound, ExploreLinks } from "@/lib/explore-types";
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
import Mark from "./Mark";
import { may, pcNameOf } from "./me";
import { opensIn } from "./OpensIn";

const isUrl = (at = "") => at.startsWith("https://");
// Where a copied path belongs: a name with "PC" in it says so already.
const onPc = (name: string) => (name === "이 PC" ? tr(name) : /PC$|(?:^|[^\p{L}\p{N}])PC(?![\p{L}\p{N}])/iu.test(name) || /^PC\d/i.test(name) ? name : name + " PC");

// Where the explorer shows it: the folder of the card in one of its stores, or any other folder of that PC, for which one has to be allowed to edit. took, or else `folder`, tells whether it is there.
type Shown = { place: string; name?: string; took?: Took; folder?: string } | { place?: undefined; folder: string };
type Box = { left: number; right: number; top: number; bottom: number };
// The page of that folder in its cloud, or with a name of the file in it. known: it is told already, as of Google Drive. Nothing for a cloud that has none.
type Page = { url?: string; no?: string };
function usePage(pc: string, job: string, place?: string, name?: string, drive?: Drive, known = ""): Page | undefined {
  const [found, setFound] = useState<Page>({ no: "확인 중" }), there = !!drive && (!!known || (place !== undefined && hasLink({ kind: drive.s3?.kind ?? "google" }))), asks = there && !known;
  useEffect(() => {
    if (!asks) return;
    let left = false;
    const look = async () => {
      const { path, entry } = await ask<ExploreFound>("/api/explore/find", "POST", { job, place, name }, pc);
      if (name && !entry) throw new Error("백업 파일 없음");
      return (await ask<ExploreLinks>("/api/explore/link", "POST", { paths: [entry?.path ?? path] }, pc)).texts[0];
    };
    look().then((url) => { if (!left) setFound({ url }); }, ({ message }: Error) => { if (!left) setFound({ no: message.startsWith("Cannot ") ? "프로그램 버전업 필요" : message }); });
    return () => { left = true; };
  }, [asks, job, place, name, pc]);
  return !there ? undefined : known ? { url: known } : found;
}
function PathMenu({ job: { id, pc = "" }, shown, drive, path, at, onCopy, onClose }: { job: JobView; shown?: Shown; drive?: Drive; path: string; at: Box; onCopy: (what: string) => void; onClose: () => void }) {
  const { place, folder = "" } = shown ?? {}, name = shown?.place !== undefined ? shown.name : undefined, [wrong, setWrong] = useState(""), asks = !!folder && may("edit");
  useEffect(() => {
    if (!asks) return;
    let left = false;
    ask("/api/explore/list", "POST", { path: folder }, pc).catch((e: Error) => { if (!left && !e.message.startsWith("Cannot ")) setWrong(e.message); }); // one with an older version is told in the explorer
    return () => { left = true; };
  }, [asks, folder, pc]);
  const no = !shown ? "서버 주소입니다" : shown.place !== undefined && shown.took?.state === "none" ? "폴더가 없음" : wrong || (place !== undefined || asks ? "" : "권한 없음");
  const known = isUrl(drive?.folder) ? drive!.folder : "", web = usePage(pc, id, place, undefined, drive, known), own = usePage(pc, id, place, name, name ? drive : undefined), page = name ? own : web;
  return <Menu at={at} label={tr("경로")} onClose={onClose} items={[
    { id: "see", text: "파일 탐색기에서 보기", sign: <Sign of="folder" />, no, act: () => openExplorer(place !== undefined ? fileLink({ pc, job: id, place, name }) : spotLink({ kind: "folder", pc, path: folder })) },
    ...(web ? [{ id: "web", text: opensIn(drive), sign: <Mark drive={drive} size={17} />, no: web.no, act: () => void window.open(web.url, "_blank", "noopener,noreferrer") }] : []),
    { id: "copy", text: "경로 복사", sign: <Sign of="copy" />, no: isUrl(path) ? "경로를 알 수 없음" : "", act: () => onCopy(path) },
    ...(page ? [{ id: "url", text: "URL 복사", sign: <Sign of="link" />, no: page.no, act: () => onCopy(page.url!) }] : []),
  ]} />;
}

// For the name of a store beside its path: the right button opens the menu of that path there. Without a path the browser has its own.
export function pathMenu(e: React.MouseEvent<HTMLElement>) {
  const path = e.currentTarget.closest("dt")?.nextElementSibling?.querySelector(`.${styles.address} [aria-haspopup="menu"]`), { clientX, clientY } = e;
  if (path && !path.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY }))) e.preventDefault();
}

// A path in the lines of a card. A click copies it, and the bubble tells of which PC or cloud it is. at: what is copied then, of a folder in Google Drive its address; text: what is written, as the names of the folders there. The menu has both. of: which store the cloud is, see accounts.ts. server: an address of a server instead. The right button opens a menu; shown: what the explorer shows then.
export default function PathCopy({ job, at, drive, of = "", shown, server = false, text = at, className = styles.copies, children = text }: { job: JobView; shown?: Shown; at: string; drive?: Drive; of?: string; server?: boolean; text?: string; className?: string; children?: ReactNode }) {
  const { pc = "" } = job, mail = useAccounts([pc])(pc, of), [menu, setMenu] = useState<{ at: Box; on: HTMLElement } | null>(null);
  const take = async (on: HTMLElement, what = at) => {
    if (!await copy(what)) return explain(on, "복사 실패", 1500, undefined, true);
    const whose = server ? tr("서버 주소입니다") : tr("{0}입니다").replace("{0}", () => (drive ? tr(cloudName(drive)) : onPc(pcNameOf(pc))));
    explainText(on, [tr(drive && isUrl(what) ? "URL 경로 복사됨" : "경로 복사됨"), whose, ...(tellsAccount(drive) && mail && mail !== UNKNOWN ? [mail] : [])].join("\n"), 2500, 420);
  };
  function open(e: React.MouseEvent<HTMLElement>) {
    if (getSelection()?.isCollapsed === false) return; // the browser has its own menu for a part that was selected
    e.preventDefault();
    const { left, bottom } = e.currentTarget.getBoundingClientRect(), x = e.clientX || left, y = e.clientY || bottom;
    setMenu({ at: { left: x, right: x, top: y, bottom: y }, on: e.currentTarget });
  }
  return <>
    <span data-keep role="button" aria-haspopup="menu" onContextMenu={open} tabIndex={0} className={className} title={text} aria-label={`${text}, ${tr(drive && isUrl(at) ? "URL 복사" : "경로 복사")}`}
      onClick={(e) => { if (getSelection()?.isCollapsed !== false) void take(e.currentTarget); /* a part of it was selected otherwise */ }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) void take(e.currentTarget); } }}>{children}</span>
    {menu && createPortal(<PathMenu job={job} shown={shown} drive={drive} path={text} at={menu.at} onCopy={(what) => void take(menu.on, what)} onClose={() => setMenu(null)} />, menu.on.closest("dialog") ?? document.body)}
  </>;
}
