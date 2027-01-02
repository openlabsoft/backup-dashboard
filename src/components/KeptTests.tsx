import { useEffect, useRef, useState } from "react";
import type { BoxLive, DrillKept } from "@/lib/drill-kinds";
import { restoreText } from "@/lib/words";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import cards from "./Backups.module.css";
import Bubble from "./Bubble";
import DockAccess, { Copied } from "./DockAccess";
import { buttonState } from "./explain";
import { bytes, timestamp } from "./format";
import Glide from "./Glide";
import Icon, { Sign } from "./Icon";
import styles from "./KeptTests.module.css";
import { at, may } from "./me";
import PathCopy from "./PathCopy";

type Look = Omit<BoxLive, "state"> & { state: BoxLive["state"] | "looks" };
const STATE: Record<Look["state"], string> = { on: "켜짐", off: "꺼짐", starts: "켜는 중", gone: "없음", looks: "확인 중" };
const SOON = 1500, LATER = 15_000; // ms until it is asked again: while it changes, and otherwise
// Whether its container is on, and the switch for it.
function useLive(job: JobView, one: DrillKept, say: (text: string) => void): [Look, () => void] {
  const [live, setLive] = useState<Look>({ state: "looks" }), [round, setRound] = useState(0), way = at(job.pc, `/api/drills/${job.id}/kept/${one.id}`), box = !!one.box;
  useEffect(() => {
    if (!box) return;
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const its = document.hidden ? undefined : await ask<BoxLive>(way).catch((e: Error): BoxLive => ({ state: "off", why: e.message }));
      if (left) return;
      if (its) setLive(its);
      timer = setTimeout(look, its?.state === "starts" ? SOON : LATER);
    };
    void look();
    return () => { left = true; clearTimeout(timer); };
  }, [way, box, round]);
  const turn = () => {
    const on = live.state === "off";
    say(""); setLive({ state: on ? "starts" : "looks" });
    ask(way, "POST", { on }).catch((e: Error) => say(restoreText(e.message))).finally(() => setRound((n) => n + 1));
  };
  return [live, turn];
}

// How to get into one that is on. Its program answers on the PC with that Docker alone, so elsewhere the address leads nowhere.
function LookInside({ job, one, live }: { job: JobView; one: DrillKept; live: Look }) {
  const name = one.box!.name, far = !!(job.pc || one.pc), { port, host, blocked } = live;
  const ends = live.ends && <span>{`${timestamp(live.ends)}에 자동으로 꺼짐`}</span>;
  if (!port) return <div className={styles.inside}>
    <Copied name="파일 보기"><span data-keep>{`docker exec -it -w /bd/files ${name} sh`}</span></Copied>
    <Copied name="PC로 꺼내기"><span data-keep>{`docker cp ${name}:/bd/files .`}</span></Copied>
    <p><b data-keep>{one.dock}</b><span>이 PC의 터미널에서 실행</span>{ends}</p>
  </div>;
  return <div className={styles.inside}>
    <DockAccess short on type={job.type} port={port} host={host} open={!!host} far={far} blocked={blocked} accounts={live.accounts} />
    <p><b data-keep>{one.dock}</b><span>밖으로 나가는 연결 없음</span>{ends}</p>
  </div>;
}

// What the last test of a card left on purpose: where it is, how much room it takes, and a button that deletes it.
function Kept({ job, one, no }: { job: JobView; one: DrillKept; no: string }) {
  const [asks, setAsks] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState(""), frame = useRef<HTMLDivElement>(null);
  const [live, turn] = useLive(job, one, setSaid), wrong = said || (live.state === "off" && live.why ? restoreText(live.why) : "");
  const drop = () => {
    setAsks(false); setBusy(true); setSaid("");
    ask(at(job.pc, `/api/drills/${job.id}/kept/${one.id}`), "DELETE").catch((e: Error) => { setSaid(restoreText(e.message)); setBusy(false); });
  };
  return (
    <li>
      <i>{one.box ? <Icon type="docker" /> : <Sign of="folder" />}</i>
      <div className={styles.about}>
        <span><b>{one.box ? "남긴 컨테이너" : "남긴 폴더"}</b>{one.box && <em data-state={live.state}>{STATE[live.state]}</em>}{one.size !== undefined && <em data-keep>{bytes(one.size)}</em>}<small>{timestamp(one.at)}</small></span>
        {one.box ? <span className={styles.at}><b data-keep>{one.box.name}</b><small data-keep>{one.dock}</small></span> : <PathCopy job={job} at={one.dir!} shown={{ folder: one.dir! }} className={styles.at} />}
        {wrong && <p role="alert">{wrong}</p>}
      </div>
      <div ref={frame} className={styles.act}>
        {one.box && live.state !== "gone" && live.state !== "looks" && <button type="button" {...buttonState(live.state === "starts" ? "켜는 중" : no || (may("edit") ? "" : "권한 없음"), live.state === "starts" || no ? "busy" : "unavailable")} onClick={turn}><Sign of="power" />{live.state === "off" ? "켜기" : "끄기"}</button>}
        <button type="button" aria-expanded={asks} {...buttonState(busy ? "삭제 중" : no || (may("delete") ? "" : "삭제 권한 없음"), busy || no ? "busy" : "unavailable")} onClick={() => setAsks(true)}><Sign of="bin" />삭제</button>
        {asks && <Bubble frame={frame} onClose={() => setAsks(false)}><div className={cards.sure}>
          <b>남긴 테스트를 삭제할까요?</b>
          <p>백업 파일과 원본은 그대로</p>
          <div><button type="button" onClick={() => setAsks(false)}>취소</button><button type="button" className={cards.danger} onClick={drop}>삭제</button></div>
        </div></Bubble>}
      </div>
      {one.box && <div className={styles.open}><Glide>{live.state === "on" && <LookInside job={job} one={one} live={live} />}</Glide></div>}
    </li>
  );
}
export default function KeptTests({ job, no, inside }: { job: JobView; no: string; inside?: boolean }) {
  return job.drillKept?.length ? <ul className={styles.kept} data-inside={inside || undefined} aria-label="남긴 테스트">{job.drillKept.map((one) => <Kept key={one.id} job={job} one={one} no={no} />)}</ul> : null;
}
