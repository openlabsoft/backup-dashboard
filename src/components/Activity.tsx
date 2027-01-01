import PageNumbers from "./PageNumbers";
import { useClock } from "./visible-clock";
import { restoreText } from "@/lib/words";
import Tip from "./Tip";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Act, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import Wave from "./Wave";
import wave from "./Wave.module.css";
import { ago, time } from "./format";
import { nameOf } from "./kinds";
import { estimates, percentOf } from "./Going";
import { HERE } from "@/lib/virtual-id";
import { ask } from "./ask";
import { at } from "./me";
import { useVirtual } from "./virtual-line";

function Progress({ job }: { job: JobView }) {
  const box = useRef<HTMLSpanElement>(null);
  const percent = percentOf(job, useClock(box, estimates(job), (t) => percentOf(job, t)));
  return <span ref={box} className={styles.reading}><span className={styles.mini}><span style={{ width: `${percent}%` }} /></span><strong>{percent}%</strong></span>;
}

const FEW = 50; // as many as the program sends by itself
const ROWS = 10;
type Sources = { acts: Act[]; made: Act[]; moved: Act[] };
type Batch = { acts: Act[]; more: boolean; remaining?: number };

// Keep each cursor on its own source. A page of the merged list never needs
// more than its ending row number from either source.
function usePast(first: Act[], virtual: boolean, through: number) {
  const anchor = first.at(-1)?.id;
  const [past, setPast] = useState<{ anchor?: string; acts: Act[]; left?: number }>({ anchor, acts: [] });
  if (past.anchor !== anchor) setPast({ anchor, acts: [] });
  const after = past.acts.at(-1)?.id ?? anchor;
  const have = first.length + past.acts.length;
  const need = past.left === undefined ? first.length >= FEW : past.left > 0 && have < through;
  useEffect(() => {
    if (!need || !after) return;
    let closed = false;
    const url = `/api/activity?after=${encodeURIComponent(after)}`;
    const request = virtual ? ask<Batch>(at(HERE, url)) : ask<Batch>(url);
    void request.then(({ acts, more, remaining }) => {
      if (closed) return;
      setPast((old) => ({ anchor, acts: [...old.acts, ...acts], left: acts.length && more ? remaining ?? 1 : 0 }));
    }, () => { /* tried again on the next page or opening */ });
    return () => { closed = true; };
  }, [after, anchor, need, virtual, through]);
  return { items: [...first, ...past.acts], left: past.left ?? 0, waiting: need && have < through };
}

function ActivityPages(live: Sources) {
  // Keep the newest rows and both cursors together until returning to the first page.
  const [choice, choose] = useState<{ page: number; held: Sources } | null>(null);
  if (choice && ((choice.held.made.length && !live.made.length) || (choice.held.moved.length && !live.moved.length))) choose(null);
  const { acts, made, moved } = choice?.held ?? live;
  const wanted = choice?.page ?? 1;
  const real = usePast(acts, false, wanted * ROWS);
  const own = usePast(made, true, wanted * ROWS);
  const all = moved.length || own.items.length ? [...moved, ...real.items, ...own.items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : real.items;
  const pages = Math.ceil((all.length + real.left + own.left) / ROWS);
  const [shown, setShown] = useState(1);
  const page = Math.min(real.waiting || own.waiting ? shown : wanted, Math.max(1, pages));
  if (page !== shown) setShown(page);
  const start = (page - 1) * ROWS;
  const rows = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => { rows.current!.scrollTop = 0; }, [page]);
  return (
    <div className={styles.acts}>
      <ul ref={rows} data-paged={pages > 1 || undefined}>
        {!all.length && <li>활동 없음</li>}
        {all.slice(start, start + ROWS).map((act) => (
          <li key={act.id}>
            <Tip head={restoreText(act.text) || act.name} at={act.at} tone={act.tone} className={`${styles.dot} ${styles[act.tone]}`} />
            <p><b>{act.name}</b>{restoreText(act.text)}{act.by !== undefined && <small className={styles.by}>{act.by || "자동"}</small>}</p>
            <time dateTime={act.at}>{time(act.at)}</time>
          </li>
        ))}
      </ul>
      <div className={styles.year}>최근 1년까지 보관됨</div>
      <PageNumbers page={page} pages={pages} onPage={(next) => choose(next === 1 ? null : { page: next, held: choice?.held ?? live })} />
    </div>
  );
}

// One line at the top: the backup that is running, or the last thing that happened. Opens the list of what happened before.
export default function Activity({ jobs, acts, pcName }: { jobs: JobView[]; acts: Act[]; pcName: (job: JobView) => string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { moved: transfers, others: { acts: made } } = useVirtual();
  const moved = transfers.map((t) => t.act);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const running = jobs.find((j) => j.status === "running");
  const last = moved.length || made.length ? [...moved, ...acts, ...made].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] : acts[0];
  const since = last ? Date.parse(last.at) : 0;
  useClock(box, !!last && !running, (t) => ago(since, t), since, 60000);
  const name = running ? nameOf(running) : last?.name;
  const what = running ? running.detail : restoreText(last?.text ?? "활동 없음");
  const pc = running && pcName(running);
  return (
    <div className={styles.recent} ref={box}>
      <button type="button" className={styles.activity} data-running={running ? true : undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
        {running ? <>
          {!running.trying && running.cancel !== "going" ? <span className={`${styles.lit} ${wave.badge}`}><Wave text="백업 중" /></span> : <span className={styles.lit}><span>백업 중</span></span>}
          <span className={styles.details}>
            <span className={styles.identity}><b>{name}</b>{pc && <span>[<bdi>{pc}</bdi>]</span>}</span>
            <span className={styles.what}>{what}</span>
          </span>
          <Progress job={running} />
          {running.cancel !== "going" && <i className={styles.crest} aria-hidden="true" />}
        </> : <>
          <span className={last ? styles[last.tone] : styles.off}>최근 활동</span>
          {name && <b>{name}</b>}
          <span key={last?.id} className={`${styles.what} ${styles.fresh}`}>{what}</span>
          {last && <span className={styles.when}>{ago(Date.parse(last.at))}</span>}
        </>}
      </button>
      {open && <ActivityPages acts={acts} made={made} moved={moved} />}
    </div>
  );
}
