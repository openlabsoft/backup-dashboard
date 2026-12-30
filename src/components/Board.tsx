import type { JobView, PcView } from "@/lib/types";
import styles from "./Backups.module.css";
import { time } from "./format";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import State from "./Online";
import look from "./Pcs.module.css";
import { trouble } from "./trouble";

const Box = ({ pc, trouble, onPick }: { pc: PcView; trouble: string; onPick: (id: string) => void }) => (
  <button type="button" className={look.pc} data-away={!pc.online} data-bad={!pc.online || pc.bad > 0} onClick={() => onPick(pc.id)}>
    <span className={look.name}><Sign of="pc" /><b title={pc.name}>{pc.name}</b><State online={pc.online} /></span>
    <span className={look.sums}><span className={pc.ok ? styles.ok : undefined}>{`성공 ${pc.ok}`}</span><span className={pc.bad ? styles.failed : undefined}>{`실패 ${pc.bad}`}</span><span className={pc.busy ? styles.running : undefined}>{`백업 중 ${pc.busy}`}</span></span>
    <span className={look.next}>다음 백업 <b>{pc.next ? time(pc.next) : "\u00a0"}</b></span>
    <span className={look.trouble} title={trouble}>{trouble || "\u00a0"}</span>
  </button>
);

// How all of them stand, at one glance: what is wrong comes first. A press goes to the backups of that PC.
export default function Board({ list, jobs, onPick }: { list: PcView[]; jobs: JobView[]; onPick: (id: string) => void }) {
  const sum = (of: "ok" | "bad" | "busy") => list.reduce((n, p) => n + p[of], 0);
  const away = list.filter((p) => !p.online).length;
  const sums: [string, number, string?][] = [["PC", list.length], ["연결 끊김", away, styles.failed], ["백업 성공", sum("ok"), styles.ok], ["백업 실패", sum("bad"), styles.failed], ["백업 중", sum("busy"), styles.running]];
  const rank = (p: PcView) => (p.bad ? 0 : p.online ? 2 : 1);
  return (
    <section aria-label="상황판">
      <dl className={look.sum}>{sums.map(([name, n, tone]) => <div key={name}><dt>{name}</dt><dd className={n ? tone : undefined}>{n}</dd></div>)}</dl>
      <div className={look.all}>
        {[...list].sort((a, b) => rank(a) - rank(b)).map((pc) => <Box key={pc.id} pc={pc} trouble={jobs.filter((j) => (j.pc ?? "") === pc.id && trouble(j)).map(nameOf).join(", ")} onPick={onPick} />)}
      </div>
    </section>
  );
}
