import { useId, useLayoutEffect } from "react";
import type { JobView } from "@/lib/types";
import ways from "./DrillWays.module.css";
import { explain } from "./explain";
import { Browse } from "./Finder";
import { Sign } from "./Icon";
import { visit, visited } from "./me";
import { keyOf } from "./Tree";

export type Into = { other: boolean; dir: string }; // dir: the one that was chosen last, also while it goes to the original place
const WAYS = [[false, "bring", "원래 위치", "지금 있는 폴더와 바꾸기"], [true, "folder", "다른 폴더", "원본은 그대로 두고 새 폴더에 복원"]] as const;

// own: the original folders. In one of them nothing can be restored, so none is chosen there.
function Folders({ job, own, start, onPick, onClose }: { job: JobView; own: string[]; start: string; onPick: (dir: string) => void; onClose: () => void }) {
  useLayoutEffect(() => { const before = visited(); visit(job.pc); return () => visit(before); }, [job.pc]); // those of the PC that the card is on, and before the first is asked for
  const inside = (at: string) => own.some((one) => { const top = keyOf(one), here = keyOf(at); return !!top && (here === top || here.startsWith(top + (top.includes("\\") ? "\\" : "/"))); });
  return <Browse title="복원할 폴더" start={start} files={false} make not={(at) => (inside(at) ? "원본 폴더와 그 안에는 복원할 수 없음" : "")} onPick={onPick} onClose={onClose} />;
}

// Where the last part of a restore puts the backup. no: why nothing can be changed now; picking: the folders are shown; onAsk: the other folder was pressed, and none is chosen yet.
export default function RestoreWhere({ job, own, into, no, picking, onPicking, onAsk, onInto }: { job: JobView; own: string[]; into: Into; no: string; picking: boolean; onPicking: (on: boolean) => void; onAsk: () => void; onInto: (into: Into) => void }) {
  const group = useId();
  return <>
    <div className={`${ways.way} ${ways.two}`} role="radiogroup" aria-label="복원할 곳">{WAYS.map(([other, sign, name, about]) => (
      <label key={name}>
        <input type="radio" name={group} checked={into.other === other} onClick={() => { if (!no && other && !into.dir) onAsk(); }} onChange={(e) => { if (no) { explain(e.currentTarget.parentElement!, no); return; } onInto({ ...into, other }); }} />
        <i><Sign of={sign} /></i><span><b>{name}</b><small>{about}</small></span>
      </label>
    ))}</div>
    {picking && <Folders job={job} own={own} start={into.dir} onPick={(dir) => { onPicking(false); onInto({ other: true, dir }); }} onClose={() => onPicking(false)} />}
  </>;
}
