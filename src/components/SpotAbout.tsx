import { type RefObject } from "react";
import { createPortal } from "react-dom";
import { cloudName } from "@/lib/steps";
import base from "./Backups.module.css";
import Bubble from "./Bubble";
import CloudAccount from "./CloudAccount";
import { copyPath, hasAccount, openPath } from "./Eggs";
import shell from "./Eggs.module.css";
import { buttonState } from "./explain";
import type { Spot } from "./files-of";
import { Sign } from "./Icon";
import Mark from "./Mark";
import { pcNameOf } from "./me";
import { opensIn, Out } from "./OpensIn";
import type { JobView } from "@/lib/types";
import look from "./SpotAbout.module.css";
import StoreRole from "./StoreRole";

// What is told of the place of a file, in a bubble at its kind. The way there is a button that says where it leads.
export default function SpotAbout({ job, spot, title, path, web, opens, no, account, frame, on, onClose }: { job: JobView; spot: Spot; title: string; path: string; web: string; opens: boolean; no: string | false; account: string; frame: RefObject<HTMLElement | null>; on: HTMLElement; onClose: () => void }) {
  const { drive, pc } = spot, kind = drive ? cloudName(drive) : "폴더", name = pcNameOf(pc);
  const facts: [string, React.ReactNode][] = [
    ...(title !== kind ? [["저장소", title] as [string, string]] : []),
    ...(drive && hasAccount(drive) ? [["계정", <CloudAccount key="account" pc={pc} drive={drive} of={account} />] as [string, React.ReactNode]] : []),
    ["PC", <span key="pc" data-keep>{name}</span>],
    ...(!web ? [["위치", <span key="at" data-keep>{drive ? drive.folder : spot.dir}</span>] as [string, React.ReactNode]] : []),
  ];
  return createPortal(<Bubble info frame={frame} onClose={onClose}>
    <div className={look.about}>
      <header><Mark drive={drive} size={20} /><strong>{kind}</strong><StoreRole copy={spot.copy} /></header>
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <footer className={`${shell.buttons} ${shell.set}`}>
        {web ? <a href={web} target="_blank" rel="noopener noreferrer"><Sign of="open" />{opensIn(drive)}<Out /></a>
          : <button type="button" className={base.primary} {...buttonState(no, "unavailable")} onClick={(e) => void (opens ? openPath(e.currentTarget, path, job) : copyPath(e.currentTarget, path, name, !!drive))}><Sign of={opens ? "folder" : "copy"} />{opens ? opensIn() : "경로 복사"}</button>}
      </footer>
    </div>
  </Bubble>, on.closest("main") ?? document.body);
}
