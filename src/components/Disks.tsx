import { pollAfter } from "./poll";
import Tip from "./Tip";
import { deleteWait, useTransfers } from "./transfers";
import { block } from "./explain";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { CardView, DisksView, KeptView, PlaceView, SpotView } from "@/lib/disks";
import type { JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Disks.module.css";
import Arrow from "./Arrow";
import DisksDrop from "./DisksDrop";
import { bytes, time } from "./format";
import Fold from "./Fold";
import { useFold } from "./folds";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import { at, may } from "./me";
import State from "./Online";
import Tidy, { ManageDisk } from "./Tidy";

const AGAIN = 30_000, SOON = 3000; // ms until it is asked again: usually, and while something is still being measured
const NONE = "\u00a0";
type Known = { view?: DisksView; problem?: string };
type Low = 0 | 1 | 2;
const LOW = ["", "용량 얼마 안 남음", "용량 부족"];

let last: Record<string, Known> = {}; // what was said before, to begin with when somebody comes back to this tab
// What each PC says of its disks. One that cannot be asked keeps what it said last.
function useDisks(list: PcView[], jobs: JobView[], open: string[]): [Record<string, Known>, () => void, number] {
  const [known, setKnown] = useState(last);
  const [turn, setTurn] = useState(0);
  const polls = useRef(new Map<string, { key: string; stop: () => void }>());
  useEffect(() => {
    const active = polls.current;
    return () => { for (const poll of active.values()) poll.stop(); active.clear(); };
  }, []);
  useEffect(() => {
    // A new reading from one worker only calls that PC, including when a second store changed.
    const byPc = new Map<string, unknown[]>();
    for (const pc of list) if (pc.online) byPc.set(pc.id, []);
    for (const job of jobs) {
      const rooms = Object.values(job.rooms ?? {}).map((r) => [r.free, r.short, r.more]);
      byPc.get(job.pc ?? "")?.push([job.id, job.log[0]?.at, job.keep, job.count, job.counts, rooms]);
    }
    const active = polls.current;
    for (const [id, poll] of active) if (!byPc.has(id)) {
      poll.stop();
      active.delete(id);
    }
    for (const [id, cards] of byPc) {
      const expanded = open.some((k) => k.startsWith(`${id} `));
      const key = JSON.stringify([turn, expanded, cards]);
      const previous = active.get(id);
      if (previous?.key === key) continue;
      previous?.stop();
      let left = false, timer: (() => void) | undefined;
      const look = async () => {
        const next: Known = await ask<DisksView>(at(id, `/api/disks${expanded ? "?open=yes" : ""}`)).then((view) => ({ view }), (e: Error) => ({ problem: e.message }));
        if (left) return;
        const soon = (expanded && next.view?.kept?.some((k) => k.state === "looks")) || next.view?.cards.some((c) => c.places.some((p) => p.bytes === null && !p.problem));
        setKnown((all) => (last = { ...all, [id]: next.view ? next : { ...all[id], ...next } }));
        timer = pollAfter(look, soon ? SOON : AGAIN);
      };
      active.set(id, { key, stop: () => { left = true; timer?.(); } });
      if (document.hidden) timer = pollAfter(look, 0); else void look();
    }
  }, [list, jobs, open, turn]);
  return [known, useCallback(() => setTurn((n) => n + 1), []), turn];
}

// Not among the signs that all share.
const DiskSign = () => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5.5 5h13l2.500 9v4a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18v-4z" /><path d="M3 14h18M16.500 17h1" /></svg>;
// Of those that can be known now. more: there are others.
const knownOf = (places: PlaceView[]) => { const seen = places.filter((p) => !p.problem || p.bytes); return { bytes: seen.length || !places.length ? sumOf(seen) : null, more: seen.length < places.length }; };
const sumOf = (all: { bytes: number | null }[]) => (all.some((one) => one.bytes === null) ? null : all.reduce((n, one) => n + one.bytes!, 0));
type Use = { card: CardView; place: PlaceView };
const usesOf = (view: DisksView, spot: SpotView): Use[] => view.cards.flatMap((card) => card.places.filter((p) => p.spot === spot.id).map((place) => ({ card, place })));
const othersOf = (view: DisksView, spot: SpotView) => view.others.filter((o) => o.spot === spot.id);
const lowOf = (view: DisksView, spot: SpotView) => [...usesOf(view, spot).map((u) => u.place), ...othersOf(view, spot)].reduce((worst, { short, more }) => ({ low: Math.max(worst.low, short) as Low, more: Math.max(worst.more, short ? more : 0) }), { low: 0 as Low, more: 0 });

const STATE: Record<NonNullable<KeptView["state"]>, string> = { looks: "확인 중", ok: "정상", other: "백업할 때와 내용이 다름", unknown: "확인 불가" };
const DRILL: Record<NonNullable<KeptView["drill"]>, string> = { ok: "복원 테스트 성공", failed: "복원 테스트 실패", skipped: "복원 테스트 건너뜀" };

// One kept backup in the box of its disk.
function File({ file, ...props }: Omit<React.ComponentProps<typeof DisksDrop>, "frame" | "onClose" | "at">) {
  const frame = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <li ref={frame} className={styles.file}>
      <span className={styles.name}><b title={file.name}>{file.name}</b>
        <span className={styles.states}><time>{file.at ? time(file.at) : NONE}</time>{file.state && <em data-state={file.state}>{STATE[file.state]}</em>}{file.last && <em data-state="last">가장 최근</em>}{file.drill && <em data-state={file.drill === "ok" ? "drill" : file.drill === "failed" ? "other" : "unknown"}>{DRILL[file.drill]}</em>}</span>
      </span>
      <span className={styles.size}>{file.bytes === null ? NONE : bytes(file.bytes)}</span>
      {may("delete") && <button type="button" className={styles.drop} aria-label={`${file.name} 삭제`} {...block(file.no || props.waiting || (file.state === "looks" && "확인 중"), !file.no && (!!props.waiting || file.state === "looks"))} aria-expanded={open || undefined} onClick={() => setOpen(!open)}><Sign of="remove" />삭제</button>}
      {open && may("delete") && <DisksDrop {...props} file={file} frame={frame} onClose={() => setOpen(false)} />}
    </li>
  );
}

// One disk or account: how full it is and with what, and below it every backup that is there.
type Opened = [string[], (keys: string[]) => void]; // the backups of which every file is shown
const Spot = memo(function Spot({ view, spot, jobs, owner, pc, opened: [open, setOpen], onDone }: { view: DisksView; spot: SpotView; jobs: JobView[]; owner: PcView; pc?: string; opened: Opened; onDone: () => void }) {
  const on = owner.id;
  const transfers = useTransfers();
  const [manage, setManage] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const uses = usesOf(view, spot), others = othersOf(view, spot);
  const ours = sumOf([...uses.map((u) => u.place), ...others]);
  const { total, free } = spot, { low, more } = lowOf(view, spot);
  const rest = total !== null && free !== null && ours !== null ? Math.max(0, total - free - ours) : null;
  const part = (n: number | null) => ({ width: `${total && n ? Math.min(100, Math.max(0.6, (n / total) * 100)) : 0}%` });
  const files = view.kept?.filter((k) => k.spot === spot.id) ?? [];
  const [expanded, setExpanded] = useFold(`disk cards ${on} ${spot.id}`, true);
  const summary = uses.length > 0 && !!view.kept;
  const count = uses.reduce((n, u) => n + u.place.count, 0);
  const hidden = uses.find(({ card, place }) => place.problem && !files.some((k) => k.job === card.id && k.place === place.id));
  const facts: [string, string, number | null][] = [["ours", "백업", ours], ["rest", "백업이 아닌 것", rest], ["free", "남은 용량", free], ["", "전체", total]];
  const nameAt = (id: string) => { const job = jobs.find((j) => j.id === id) ?? view.cards.find((c) => c.id === id); return job ? nameOf(job) : NONE; };
  return (
    <article className={styles.spot} data-low={low || undefined}>
      {low > 0 && <p className={styles.low}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4 2.8 20h18.4zM12 10v4.500M12 17.300v.1" /></svg><b>{LOW[low]}</b>{more > 0 && <span key={bytes(more)}>{`약 ${bytes(more)} 더 필요`}</span>}</p>}
      <header>
        {spot.cloud ? <Mark drive={spot.cloud as never} size={19} /> : <DiskSign />}
        <h3 title={spot.name}>{spot.name}{spot.about && <small>{spot.about}</small>}{pc && <small>{pc}</small>}</h3>
        <span className={styles.days}>{spot.days === null ? NONE : spot.days > 365 ? "가득 차기까지 1년 넘게 남음" : `약 ${spot.days}일 뒤 가득 참`}</span>
      </header>
      <div className={styles.bar} data-none={!total || undefined} aria-hidden="true"><i data-of="ours" style={part(ours)} /><i data-of="rest" style={part(rest)} /></div>
      <dl>{facts.map(([of, name, n]) => <div key={name} data-of={of}><dt>{of && <i aria-hidden="true" />}{name}</dt><dd key={n === null ? NONE : bytes(n)}>{n === null ? NONE : bytes(n)}</dd></div>)}</dl>
      {summary && <div className={styles.sum} ref={controls}>
        <span>백업 파일<b key={count}>{`${count}개`}</b></span>
        <button type="button" className={styles.manage} aria-haspopup="dialog" aria-expanded={manage} onClick={() => setManage(!manage)}>관리</button>
        {hidden && <Tip as="em" head={hidden.place.problem || "목록 확인 불가"}>목록 확인 불가</Tip>}
        <Arrow open={expanded} name="백업 파일" onTurn={() => setExpanded(!expanded)} />
      </div>}
      {manage && summary && <ManageDisk frame={controls} pc={owner} jobs={jobs} title={spot.name} onDone={onDone} onClose={() => setManage(false)}
        disk={{ spot: spot.id, listed: uses.flatMap(({ card, place }) => {
          if (card.trashed || card.sync || place.problem) return [];
          const names = files.filter((k) => !k.guest && !k.no && k.job === card.id && k.place === place.id).map((k) => k.name);
          return names.length ? [{ job: card.id, place: place.id, names }] : [];
        }) }} />}
      {uses.length + others.length > 0 && (
        <Fold open={!summary || expanded} lazy><ul className={styles.cards}>
          {uses.map(({ card, place }) => {
            const key = `${on} ${card.id} ${place.id}`, shown = open.includes(key);
            const title = nameAt(card.id);
            const waiting = deleteWait(jobs.find(j => j.id === card.id && (j.pc ?? "") === on), transfers);
            const its = files.filter((k) => k.job === card.id && k.place === place.id);
            return (
              <li key={key} data-kind={card.type} className={styles.both}><div className={styles.row}>
                <span className={styles.icon}><Icon type={card.type} /></span>
                <span className={styles.name}><b>{nameOf(card)}</b>{place.problem ? <small className={styles.problem} title={`${place.problem} (${place.at})`}>{place.problem}</small> : <small title={place.at}>{place.store ? `${place.store} (${place.at})` : place.at}</small>}</span>
                <span key={place.count} className={styles.count}>{place.store || (place.problem && place.count) ? (place.store ? `${place.count}개` : `${place.count} / ${card.keep}개`) : card.trashed ? "휴지통" : card.sync ? "동기화" : place.problem && !place.count ? NONE : `${place.count} / ${card.keep}개`}</span>
                <span key={`size ${place.bytes}`} className={styles.size}>{place.problem ? <em>확인 불가</em> : place.bytes === null ? <small>용량 재는 중</small> : bytes(place.bytes)}</span>
                {its.length > 0 && <Arrow open={shown} name={nameOf(card)} onTurn={() => setOpen(shown ? open.filter((k) => k !== key) : [...open, key])} />}
              </div><Fold open={shown && its.length > 0} lazy><ul className={styles.inside}>{its.map((file) => <File key={file.name} waiting={waiting} file={file} spot={spot} type={card.type} card={title} on={on} onDone={onDone} />)}</ul></Fold></li>
            );
          })}
          {others.map((o) => (
            <li key={`${o.what} ${o.job}`} data-other className={styles.row}>
              <span className={styles.icon}><Sign of="folder" /></span>
              <span className={styles.name}><b>{o.what === "temp" ? "중간 저장 폴더" : "복원 테스트 폴더"}</b><small title={o.at}>{o.at}</small></span>
              <span className={styles.count} title={nameAt(o.job)}>{nameAt(o.job)}</span>
              <span className={styles.size}>{o.bytes === null ? NONE : bytes(o.bytes)}</span>
            </li>
          ))}
        </ul></Fold>
      )}
    </article>
  );
});

// How much room the backups take, on every PC and in every cloud. Only files that this program made are ever listed or deleted here.
export default function Disks({ management, list, jobs, pcOf, label }: { management: boolean; list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; label: string }) {
  const opened = useState<string[]>([]);
  const [known, again, turn] = useDisks(list, jobs, opened[0]);
  const several = !!pcOf;
  const seen = list.flatMap((pc) => { const view = known[pc.id]?.view; return view ? [{ pc, view }] : []; });
  const clouds = seen.flatMap(({ pc, view }) => view.spots.filter((s) => s.cloud).map((spot) => ({ pc, view, spot })));
  return (
    <>
    <Fold open={management} lazy><Tidy list={list} jobs={jobs} again={again} turn={turn} /></Fold>
    <section className={styles.disks} aria-label={label}>
      {list.map((pc) => {
        const { view, problem } = known[pc.id] ?? {};
        const disks = view?.spots.filter((s) => !s.cloud).sort((a, b) => Number(usesOf(view, b).length > 0) - Number(usesOf(view, a).length > 0)) ?? [];
        const all = view && knownOf(view.cards.flatMap((c) => c.places));
        return (
          <section key={pc.id} className={styles.group} data-away={!pc.online || undefined}>
            <h2><Sign of="pc" /><span title={pc.name}>{pc.name}</span>{several && <State online={pc.online} />}<em>백업 전체<b key={all?.bytes}>{typeof all?.bytes === "number" ? (all.more ? `${bytes(all.bytes)} 이상` : bytes(all.bytes)) : NONE}</b></em></h2>
            {problem && <p role="alert">{problem}</p>}
            <div className={styles.spots}>{disks.map((spot) => <Spot key={spot.id} view={view!} spot={spot} jobs={jobs} owner={pc} opened={opened} onDone={again} />)}</div>
          </section>
        );
      })}
      {clouds.length > 0 && (
        <section className={styles.group}>
          <h2><Sign of="up" /><span>클라우드</span></h2>
          <div className={styles.spots}>{clouds.map(({ pc, view, spot }) => <Spot key={`${pc.id} ${spot.id}`} view={view} spot={spot} jobs={jobs} owner={pc} opened={opened} onDone={again} pc={several ? pc.name : undefined} />)}</div>
        </section>
      )}
    </section>
    </>
  );
}
