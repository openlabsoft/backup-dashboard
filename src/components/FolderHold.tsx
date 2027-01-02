import { useEffect, useState } from "react";
import type { HoldState } from "@/lib/restore-types";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import { buttonState } from "./explain";
import { Sign } from "./Icon";
import { at } from "./me";
import own from "./RestoreTab.module.css";

const MOST = 5;
// Whether the original folders can be exchanged right now, and which programs keep them from it. It is looked up when this is shown, when `turn` changes and when somebody asks for it.
// An older dashboard does not know that question: then there is nothing to say.
export default function FolderHold({ job, turn }: { job: JobView; turn: string }) {
  const [times, setTimes] = useState(0), key = `${job.id} ${turn} ${times}`;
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
  const by = all.flatMap((one) => one.by), ways = by.filter(({ off }) => !off), service = state !== "used" && by.length > 0;
  const [name, sign] = ({ busy: ["확인 중", "search"], free: ["바꿀 수 있음", "check"], used: ["사용 중", "lock"], denied: ["권한이 없어 바꿀 수 없음", "lock"], unknown: ["확인할 수 없음", "help"] } as const)[state];
  return (
    <div className={own.fact}>
      <b>폴더 사용 여부</b>
      <div className={own.hold} role="status">
        <p><em data-s={state}><Sign of={sign} />{name}</em>
          {state === "used" && <small>{ways.length ? "아래 프로그램을 닫은 뒤 다시 확인" : "어떤 프로그램인지 모름"}</small>}
          {service && !busy && <small>서비스가 사용 중. 복원할 때 끔</small>}
          {state === "free" && part && <small>폴더가 많아 일부만 확인</small>}</p>
        {state === "used" && ways.length > 0 && <ul>{ways.slice(0, MOST).map((one) => <li key={one.pid}><b data-keep>{one.name || one.program}{one.name && one.program && <small>{one.program}</small>}</b><span data-keep title={one.at}><bdi>{one.at}</bdi></span></li>)}
          {ways.length > MOST && <li><small>{`외 ${ways.length - MOST}개`}</small></li>}</ul>}
      </div>
      <div className={own.acts}><button type="button" {...buttonState(busy ? "확인 중" : "", "busy")} onClick={() => setTimes((n) => n + 1)}><Sign of="restore" />다시 확인</button></div>
    </div>
  );
}