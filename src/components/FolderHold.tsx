import { useEffect, useState } from "react";
import type { Holder, HoldState } from "@/lib/restore-types";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import { buttonState } from "./explain";
import { Sign } from "./Icon";
import { at } from "./me";
import own from "./RestoreTab.module.css";

const MOST = 5;
// Each program once with how many of it run, first those that somebody has to close. What a service started is told apart from the same program started by hand.
function crowd(all: Holder[]) {
  const by = new Map<string, Holder & { pids: Set<number> }>();
  for (const one of all) {
    const key = [one.name, one.program, !!one.off].join("\n"), its = by.get(key);
    if (its) its.pids.add(one.pid); else by.set(key, { ...one, pids: new Set([one.pid]) });
  }
  return [...by.values()].sort((a, b) => Number(!!a.off) - Number(!!b.off));
}
// Which programs use the original folders right now, and whether they keep them from being exchanged. It is looked up when this is shown, when `turn` changes and when somebody asks for it.
// An older dashboard does not know that question: then there is nothing to say.
export default function FolderHold({ job, turn }: { job: JobView; turn: string }) {
  const [more, setMore] = useState(false), [times, setTimes] = useState(0), key = `${job.id} ${turn} ${times}`;
  const [told, setTold] = useState<{ key: string; all: HoldState[] | null }>({ key: "", all: [] });
  useEffect(() => {
    let left = false;
    const tell = (all: HoldState[] | null) => { if (!left) setTold({ key, all }); };
    ask<HoldState[]>(at(job.pc, `/api/restores/${job.id}/hold`)).then((all) => tell(Array.isArray(all) ? all : null), () => tell(null));
    return () => { left = true; };
  }, [job.pc, job.id, key]);
  const busy = told.key !== key, { all } = told;
  if (!all || (!busy && !all.length)) return null;
  const state = busy ? "busy" : (["denied", "used", "unknown"] as const).find((one) => all.some((its) => its.state === one)) ?? "free", part = all.some((one) => one.part);
  const by = busy ? [] : crowd(all.flatMap((one) => one.by)), ways = by.some(({ off }) => !off), few = more ? by : by.slice(0, MOST);
  const [name, sign] = ({ busy: ["확인 중", "search"], free: [by.length ? "있음" : "없음", "check"], used: ["있음", "lock"], denied: ["권한이 없어 바꿀 수 없음", "lock"], unknown: ["확인할 수 없음", "help"] } as const)[state];
  return (
    <div className={own.fact} data-tall={by.length > 0 || undefined}>
      <b>원본 폴더를 사용하고 있는 프로그램</b>
      <div className={own.hold} role="status">
        <p><em data-s={state}><Sign of={sign} />{name}</em>
          {state === "used" && <small>{ways ? "끄고 나서 다시 확인을 눌러 주세요" : "어떤 프로그램인지 모름"}</small>}
          {state === "free" && part && <small>폴더가 많아 일부만 확인</small>}</p>
        {by.length > 0 && <ul>{few.map((one) => <li key={one.pid}><b data-keep>{one.name || one.program}{one.name && one.program && one.name !== one.program && <small>{one.program}</small>}{one.pids.size > 1 && <small>{`(${one.pids.size}개)`}</small>}</b><i data-off={one.off}>{one.off ? "복원할 때 잠깐 끄고 다시 켬" : "직접 꺼 주세요"}</i><span data-keep title={one.at}><bdi>{one.at}</bdi></span></li>)}</ul>}
        {by.length > MOST && <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "접기" : `외 ${by.length - MOST}개 보기`}</button>}
      </div>
      <div className={own.acts}><button type="button" {...buttonState(busy ? "확인 중" : "", "busy")} onClick={() => setTimes((n) => n + 1)}><Sign of="restore" />다시 확인</button></div>
    </div>
  );
}