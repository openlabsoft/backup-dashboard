import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type { CardView, DisksView, FileView, KeptView, PlaceView, SpotView } from "@/lib/disks";
import { FIXED } from "@/lib/fixed";
import type { JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Disks.module.css";
import Clean, { type Item, Rule } from "./DisksClean";
import DisksDrop from "./DisksDrop";
import { bytes, time } from "./format";
import Fold from "./Fold";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import { at, may } from "./me";
import State from "./Online";
import Steady from "./Steady";

const AGAIN = 30_000, SOON = 3000; // ms until it is asked again: usually, and while something is still being measured
const NONE = "\u00a0";
type Known = { view?: DisksView; problem?: string };
type Low = 0 | 1 | 2;
const LOW = ["", "용량 얼마 안 남음", "용량 부족"];

let last: Record<string, Known> = {}; // what was said before, to begin with when somebody comes back to this tab
// What each PC says of its disks. One that cannot be asked keeps what it said last.
function useDisks(list: PcView[], jobs: JobView[], open: string[]): [Record<string, Known>, () => void] {
  const [known, setKnown] = useState(last);
  const [turn, setTurn] = useState(0);
  const pcs = list.filter((p) => p.online).map((p) => p.id).join();
  const newest = jobs.map((j) => `${j.id} ${j.log[0]?.at ?? ""} ${j.count} ${j.keep}`).join();
  const wanted = list.filter((p) => open.some((k) => k.startsWith(`${p.id} `))).map((p) => p.id).join(); // whose files are looked at one by one
  const some = open.length > 0;
  useEffect(() => {
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      let soon = false;
      await Promise.all(pcs.split(",").map(async (id) => {
        const next: Known = await ask<DisksView>(at(id, `/api/disks${some && wanted.split(",").includes(id) ? "?open=yes" : ""}`)).then((view) => ({ view }), (e: Error) => ({ problem: e.message }));
        if (left) return;
        soon ||= !!next.view?.kept?.some((k) => some && k.state === "looks" && wanted.split(",").includes(id)) || !!next.view?.cards.some((c) => c.places.some((p) => p.bytes === null && !p.problem));
        setKnown((all) => (last = { ...all, [id]: next.view ? next : { ...all[id], ...next } }));
      }));
      if (!left) timer = setTimeout(look, soon ? SOON : AGAIN);
    };
    void look();
    return () => { left = true; clearTimeout(timer); };
  }, [pcs, newest, turn, wanted, some]);
  return [known, useCallback(() => setTurn((n) => n + 1), [])];
}

// Not among the signs that all share.
const DiskSign = () => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5.5 5h13l2.500 9v4a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18v-4z" /><path d="M3 14h18M16.500 17h1" /></svg>;
const Pill = ({ low }: { low: Low }) => <b className={styles.pill} data-low={low || undefined}>{LOW[low] || NONE}</b>;
// Of those that can be known now. more: there are others.
const knownOf = (places: PlaceView[]) => { const seen = places.filter((p) => !p.problem || p.bytes); return { bytes: seen.length || !places.length ? sumOf(seen) : null, more: seen.length < places.length }; };
const sumOf = (all: { bytes: number | null }[]) => (all.some((one) => one.bytes === null) ? null : all.reduce((n, one) => n + one.bytes!, 0));
type Use = { card: CardView; place: PlaceView };
const usesOf = (view: DisksView, spot: SpotView): Use[] => view.cards.flatMap((card) => card.places.filter((p) => p.spot === spot.id).map((place) => ({ card, place })));
const othersOf = (view: DisksView, spot: SpotView) => view.others.filter((o) => o.spot === spot.id);
const lowOf = (view: DisksView, spot: SpotView) => [...usesOf(view, spot).map((u) => u.place), ...othersOf(view, spot)].reduce((worst, { short, more }) => ({ low: Math.max(worst.low, short) as Low, more: Math.max(worst.more, short ? more : 0) }), { low: 0 as Low, more: 0 });

const STATE: Record<NonNullable<KeptView["state"]>, string> = { looks: "확인 중", ok: "정상", other: "백업할 때와 내용이 다름", unknown: "확인 불가" };
const DRILL: Record<NonNullable<KeptView["drill"]>, string> = { ok: "복원 훈련 성공", failed: "복원 훈련 실패", skipped: "복원 훈련 건너뜀" };

// One kept backup in the box of its disk.
function File({ file, onDrop }: { file: KeptView; onDrop: () => void }) {
  return (
    <li className={styles.file}>
      <span className={styles.name}><b title={file.name}>{file.name}</b>
        <span className={styles.states}><time>{file.at ? time(file.at) : NONE}</time>{file.state && <em data-state={file.state}>{STATE[file.state]}</em>}{file.last && <em data-state="last">마지막 성공</em>}{file.drill && <em data-state={file.drill === "ok" ? "drill" : file.drill === "failed" ? "other" : "unknown"}>{DRILL[file.drill]}</em>}</span>
      </span>
      <span className={styles.size}>{file.bytes === null ? NONE : bytes(file.bytes)}</span>
      {may("delete") && <button type="button" className={styles.drop} aria-label={`${file.name} 삭제`} title={file.no} disabled={!!file.no || file.state === "looks"} onClick={onDrop}><Sign of="remove" />삭제</button>}
    </li>
  );
}

// The files of one backup. They are only made while they are shown, or on their way out: with many PCs there are thousands of them.
const OUT = 400; // ms, a little longer than Fold takes to close
function Files({ open, files, onDrop }: { open: boolean; files: KeptView[]; onDrop: (file: KeptView) => void }) {
  const [here, setHere] = useState(open);
  if (open && !here) setHere(true);
  useEffect(() => {
    if (open || !here) return;
    const timer = setTimeout(() => setHere(false), OUT);
    return () => clearTimeout(timer);
  }, [open, here]);
  return <Fold open={open}>{here && <ul className={styles.inside}>{files.map((file) => <File key={file.name} file={file} onDrop={() => onDrop(file)} />)}</ul>}</Fold>;
}

// One disk or account: how full it is and with what, and below it every backup that is there.
type Opened = [string[], (keys: string[]) => void]; // the backups of which every file is shown
const Spot = memo(function Spot({ view, spot, jobs, on, pc, opened: [open, setOpen], onDone, onShow }: { view: DisksView; spot: SpotView; jobs: JobView[]; on: string; pc?: string; opened: Opened; onDone: () => void; onShow: (job: JobView) => void }) {
  const uses = usesOf(view, spot), others = othersOf(view, spot);
  const ours = sumOf([...uses.map((u) => u.place), ...others]);
  const { total, free } = spot, { low } = lowOf(view, spot);
  const rest = total !== null && free !== null && ours !== null ? Math.max(0, total - free - ours) : null;
  const part = (n: number | null) => ({ width: `${total && n ? Math.min(100, Math.max(0.6, (n / total) * 100)) : 0}%` });
  const [drop, setDrop] = useState<KeptView | null>(null);
  const files = view.kept?.filter((k) => k.spot === spot.id) ?? [];
  const keys = uses.map(({ card, place }) => `${on} ${card.id} ${place.id}`);
  // From the same numbers as the lines below. Of a place that cannot be reached there is only how many there were.
  const count = uses.reduce((n, u) => n + u.place.count, 0), openable = keys.filter((_, i) => files.some((k) => k.job === uses[i].card.id && k.place === uses[i].place.id));
  const whole = openable.length > 0 && openable.every((k) => open.includes(k));
  const hidden = uses.some((u) => u.place.problem) && openable.length < keys.length;
  const facts: [string, string, number | null][] = [["ours", "백업", ours], ["rest", "백업이 아닌 것", rest], ["free", "남은 용량", free], ["", "전체", total]];
  const nameAt = (id: string) => { const job = jobs.find((j) => j.id === id) ?? view.cards.find((c) => c.id === id); return job ? nameOf(job) : NONE; };
  return (
    <article className={styles.spot} data-low={low || undefined}>
      <header>
        {spot.cloud ? <Mark drive={spot.cloud as never} size={19} /> : <DiskSign />}
        <h3 title={spot.name}>{spot.name}{spot.about && <small>{spot.about}</small>}{pc && <small>{pc}</small>}</h3>
        <Pill low={low} />
        <span className={styles.days}>{spot.days === null ? NONE : spot.days > 365 ? "가득 차기까지 1년 넘게 남음" : `약 ${spot.days}일 뒤 가득 참`}</span>
      </header>
      <div className={styles.bar} data-none={!total || undefined} aria-hidden="true"><i data-of="ours" style={part(ours)} /><i data-of="rest" style={part(rest)} /></div>
      <dl>{facts.map(([of, name, n]) => <div key={name} data-of={of}><dt>{of && <i aria-hidden="true" />}{name}</dt><dd>{n === null ? NONE : bytes(n)}</dd></div>)}</dl>
      {uses.length > 0 && view.kept && <div className={styles.sum}><span>백업 파일<b>{`${count}개`}</b></span>{hidden && <em title={uses.find((u) => u.place.problem)!.place.problem}>목록 확인 불가</em>}<button type="button" disabled={!openable.length} aria-expanded={whole} onClick={() => setOpen(whole ? open.filter((k) => !keys.includes(k)) : [...new Set([...open, ...openable])])}><Steady of={["모두 펼치기", "모두 접기"]} now={whole ? "모두 접기" : "모두 펼치기"} /><Sign of="down" /></button></div>}
      {uses.length + others.length > 0 && (
        <ul>
          {uses.map(({ card, place }) => {
            const job = jobs.find((j) => j.id === card.id), key = `${on} ${card.id} ${place.id}`, shown = open.includes(key);
            const its = files.filter((k) => k.job === card.id && k.place === place.id);
            return (
              <li key={key} data-kind={card.type} className={styles.both}><div className={styles.row}>
                <span className={styles.icon}><Icon type={card.type} /></span>
                <span className={styles.name}>{job ? <button type="button" title="백업 카드로 이동" onClick={() => onShow(job)}>{nameOf(card)}</button> : <b>{nameOf(card)}</b>}{place.problem ? <small className={styles.problem} title={`${place.problem} · ${place.at}`}>{place.problem}</small> : <small title={place.at}>{place.store ? `${place.store} · ${place.at}` : place.at}</small>}</span>
                <button type="button" className={styles.unfold} aria-expanded={shown} disabled={!its.length} title={!its.length ? undefined : shown ? "접기" : "펼치기"} onClick={() => setOpen(shown ? open.filter((k) => k !== key) : [...open, key])}>{place.store || (place.problem && place.count) ? (place.store ? `${place.count}개` : `${place.count} / ${card.keep}개`) : card.trashed ? "휴지통" : card.sync ? "동기화" : place.problem && !place.count ? NONE : `${place.count} / ${card.keep}개`}<Sign of="down" /></button>
                <span className={styles.size}>{place.problem ? <em>확인 불가</em> : place.bytes === null ? <small>용량 재는 중</small> : bytes(place.bytes)}</span>
              </div><Files open={shown} files={its} onDrop={setDrop} /></li>
            );
          })}
          {others.map((o) => (
            <li key={`${o.what} ${o.job}`} data-other className={styles.row}>
              <span className={styles.icon}><Sign of="folder" /></span>
              <span className={styles.name}><b>{o.what === "temp" ? "중간 저장 폴더" : "복원 훈련 폴더"}</b><small title={o.at}>{o.at}</small></span>
              <span className={styles.count} title={nameAt(o.job)}>{nameAt(o.job)}</span>
              <span className={styles.size}>{o.bytes === null ? NONE : bytes(o.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
      {drop && <DisksDrop file={drop} spot={spot} type={view.cards.find((c) => c.id === drop.job)!.type} card={nameAt(drop.job)} on={on} onDone={onDone} onClose={() => setDrop(null)} />}
    </article>
  );
});

// How much room the backups take, on every PC and in every cloud. Only files that this program made are ever listed or deleted here.
export default function Disks({ list, jobs, pcOf, onShow, label }: { list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void; label: string }) {
  const opened = useState<string[]>([]);
  const [known, again] = useDisks(list, jobs, opened[0]);
  const [open, setOpen] = useState<"old" | "pick" | null>(null);
  const several = !!pcOf;
  const seen = list.flatMap((pc) => { const view = known[pc.id]?.view; return view ? [{ pc, view }] : []; });
  const low = seen.flatMap(({ pc, view }) => view.spots.map((spot) => ({ pc, spot, ...lowOf(view, spot) }))).filter((one) => one.low).sort((a, b) => b.low - a.low);
  const clouds = seen.flatMap(({ pc, view }) => view.spots.filter((s) => s.cloud).map((spot) => ({ pc, view, spot })));
  const items: Item[] = useMemo(() => list.flatMap((pc) => { const view = known[pc.id]?.view; return view ? [{ pc, view }] : []; }).flatMap(({ pc, view }) => { const cards = new Map(view.cards.map((c) => [c.id, c])); return view.files.flatMap((file: FileView): Item[] => {
    const card = cards.get(file.job);
    return card ? [{ key: `${pc.id} ${file.job} ${file.name}`, pc: pc.id, pcName: several ? pc.name : "", online: pc.online, card, file, bytes: sumOf(file.places) }] : [];
  }); }), [list, known, several]);
  return (
    <section className={styles.disks} aria-label={label}>
      <div className={styles.top}>
        <Rule />
        <div className={styles.act}>
          <button type="button" aria-haspopup="dialog" onClick={() => setOpen("pick")}><Sign of="lines" />백업 파일 목록</button>
          {may("delete") && <button type="button" className={styles.first} aria-haspopup="dialog" onClick={() => setOpen("old")}><Sign of="remove" />백업 청소</button>}
        </div>
      </div>
      <section className={styles.low} data-any={low.length > 0 || undefined} aria-label="용량이 얼마 안 남은 곳">
        <h2>용량이 얼마 안 남은 곳<b>{low.length ? `${low.length}곳` : NONE}</b></h2>
        <ul>{low.map(({ pc, spot, low: how, more }) => <li key={`${pc.id} ${spot.id}`}><b>{spot.name}</b>{several && <span>{pc.name}</span>}<Pill low={how} /><span>{spot.free === null ? NONE : `남은 용량 ${bytes(spot.free)}`}</span>{more > 0 && <strong>{`약 ${bytes(more)} 더 필요`}</strong>}</li>)}</ul>
      </section>
      {list.map((pc) => {
        const { view, problem } = known[pc.id] ?? {};
        const disks = view?.spots.filter((s) => !s.cloud).sort((a, b) => Number(usesOf(view, b).length > 0) - Number(usesOf(view, a).length > 0)) ?? [];
        const all = view && knownOf(view.cards.flatMap((c) => c.places));
        return (
          <section key={pc.id} className={styles.group} data-away={!pc.online || undefined}>
            <h2><Sign of="pc" /><span title={pc.name}>{pc.name}</span>{several && <State online={pc.online} />}<em>백업 전체<b>{typeof all?.bytes === "number" ? (all.more ? `${bytes(all.bytes)} 이상` : bytes(all.bytes)) : NONE}</b></em></h2>
            {problem && <p role="alert">{problem}</p>}
            <div className={styles.spots}>{disks.map((spot) => <Spot key={spot.id} view={view!} spot={spot} jobs={jobs} on={pc.id} opened={opened} onDone={again} onShow={onShow} />)}</div>
          </section>
        );
      })}
      {clouds.length > 0 && (
        <section className={styles.group}>
          <h2><Sign of="up" /><span>클라우드</span></h2>
          <div className={styles.spots}>{clouds.map(({ pc, view, spot }) => <Spot key={`${pc.id} ${spot.id}`} view={view} spot={spot} jobs={jobs} on={pc.id} opened={opened} onDone={again} pc={several ? pc.name : undefined} onShow={onShow} />)}</div>
        </section>
      )}
      <p className={styles.note}>{`디스크는 ${FIXED.disk / 1000}초, 클라우드는 ${FIXED.cloud / 60_000}분마다 다시 확인`}<br />{`파일 상태는 목록을 펼치면 확인하고, ${FIXED.original / 3_600_000}시간이 지나면 다시 확인`}<br />가득 차는 날은 최근 30일 동안 남은 용량이 줄어든 만큼으로 계산한 예상값. 하루 한 번 기록하고, 3일 치부터 표시</p>
      {open && <Clean start={open} items={items} jobs={jobs} onDone={again} onClose={() => setOpen(null)} onShow={(job) => { setOpen(null); onShow(job); }} />}
    </section>
  );
}
