import { useEffect, useRef, useState } from "react";
import type { BoxKept, BoxSeen } from "@/lib/drill-kinds";
import { language } from "@/i18n";
import { ask } from "./ask";
import styles from "./DockBox.module.css";
import { bytes, took } from "./format";
import Icon from "./Icon";
import { at } from "./me";
import { useClock } from "./visible-clock";

// job: whose test; on: it runs now; kept: what its record says of the container once it is over.
export type Boxed = { job: { id: string; pc?: string }; on: boolean; kept?: BoxKept };
const AGAIN = 3000, SOON = 1000; // ms until it is asked for anew: with and without a container to show
const STATE: Record<string, string> = { running: "실행 중", created: "켜는 중", restarting: "켜는 중", paused: "멈춤", removing: "지우는 중" };

// The container that a test made, how it is doing, and whether it is gone afterwards.
export default function DockBox({ job: { id, pc }, on, kept }: Boxed) {
  const [seen, setSeen] = useState<{ id: string; its: BoxSeen }>(), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const its = document.hidden ? undefined : await ask<{ seen: BoxSeen | null }>(at(pc, `/api/drills/${id}/box`)).then(({ seen }) => seen, () => undefined);
      if (left) return;
      if (its !== undefined) setSeen(its ? { id, its } : undefined);
      timer = setTimeout(look, its ? AGAIN : SOON);
    };
    void look();
    return () => { left = true; clearTimeout(timer); setSeen(undefined); };
  }, [id, pc, on]);
  const now = on && seen?.id === id ? seen.its : undefined, its = now ?? (on ? undefined : kept), began = now?.began ? Date.parse(now.began) : NaN;
  const clock = useClock(box, !!now, (t) => took(Math.max(1000, t - began)), began);
  if (!its) return null;
  const gone = now ? undefined : kept?.stays ? "stays" : kept?.gone, full = now?.memory !== undefined && now.most ? Math.min(1, now.memory / now.most) : undefined;
  return (
    <div ref={box} className={styles.box} data-on={!!now || undefined} role="group" aria-label="테스트 컨테이너">
      <div className={styles.name}>
        <i><Icon type="docker" /></i>
        <span><small>테스트 컨테이너</small><b data-keep title={its.name}>{its.name}</b></span>
        {now ? <em data-state={now.state}>{STATE[now.state] ?? "멈춤"}</em> : gone !== undefined && <em data-state={gone === "stays" ? "stays" : gone ? "gone" : "left"}>{gone === "stays" ? "남김" : gone ? "지움" : "지우지 못함"}</em>}
      </div>
      <dl className={styles.facts}>
        <div><dt>ID</dt><dd data-keep>{its.id}</dd></div>
        {now && Number.isFinite(began) && <div><dt>켜진 시간</dt><dd>{took(Math.max(1000, clock - began))}</dd></div>}
        {now?.cpu !== undefined && <div><dt>CPU</dt><dd data-keep>{`${now.cpu.toLocaleString(language, { maximumFractionDigits: 1 })}%`}</dd></div>}
        {now?.memory !== undefined && <div><dt>메모리</dt><dd><span data-keep>{bytes(now.memory)}</span>{full !== undefined && <span className={styles.meter} aria-hidden="true"><i style={{ inlineSize: `${Math.max(2, full * 100)}%` }} /></span>}</dd></div>}
        {now?.free !== undefined && <div><dt>도커의 남은 공간</dt><dd data-keep>{bytes(now.free)}</dd></div>}
      </dl>
    </div>
  );
}
