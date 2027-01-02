import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TEST_ROWS } from "@/lib/drill-lists";
import type { RestoreLive, RestoreRecord, RestoreResult, RestoreView } from "@/lib/restore-types";
import type { JobView, PcView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import Arrow from "./Arrow";
import { ask } from "./ask";
import Bubble from "./Bubble";
import CardPicker from "./CardPicker";
import styles from "./DrillLog.module.css";
import { block, explain } from "./explain";
import { factsOf } from "./DrillWays";
import Fold from "./Fold";
import { bytes, time, timestamp, took } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { at, may } from "./me";
import PageNumbers from "./PageNumbers";
import { pollAfter } from "./poll";
import { count, Mark, NONE, partsNow, WORD } from "./RestoreParts";
import RestoreStage, { cannot, lastCard } from "./RestoreStage";
import own from "./RestoreTab.module.css";

const RESULTS = Object.keys(WORD) as RestoreResult[];
type Rec = RestoreRecord & { pc: string };
type Its = RestoreView & { fault?: string };
const keyOf = (pc: string | undefined, id: string) => JSON.stringify([pc ?? "", id]);

// What every PC that is shown has restored, and what it does right now. What was heard last is shown until there is news, so that whoever comes back finds the same.
let heard = new Map<string, Its>();
function useRestores(list: PcView[], tested: string) {
  const [by, setBy] = useState(heard);
  const wanted = list.map(({ id, online }) => `${id} ${online}`).join(), pcs = useRef(list), turn = useRef(0);
  useEffect(() => { pcs.current = list; });
  const look = useCallback(async () => {
    const mine = ++turn.current;
    const all = await Promise.all(pcs.current.map(async ({ id, online }): Promise<[string, Its]> => {
      if (!online) return [id, { records: [], now: null, fault: "PC와 연결이 끊김" }];
      try { const its = await ask<RestoreView>(at(id, "/api/restores")); return [id, its.tests ? its : { ...its, now: null, fault: "프로그램 버전업 필요" }]; }
      catch (e) { const { message } = e as Error; return [id, { records: [], now: null, fault: /Cannot GET|Not Found/i.test(message) ? "프로그램 버전업 필요" : message }]; }
    }));
    if (mine === turn.current) setBy(heard = new Map(all));
  }, []);
  const busy = [...by.values()].some(({ now, waits }) => (now && !now.asks && !now.rests) || waits?.length);
  useEffect(() => { void look(); return pollAfter(() => void look(), busy ? 1000 : 5000, true); }, [look, wanted, busy, tested]);
  return { by, look };
}

function Detail({ r, pc }: { r: Rec; pc?: string }) {
  const apart = r.steps.some(({ id }) => id === "tried"), found = [r.where ?? "", r.files === undefined ? "" : `파일 ${count(r.files)}개`, r.size ? bytes(r.size) : ""];
  const checked = [...(r.how === "unzip" ? ["프로그램이 켜지는지는 확인 안 함"] : []), ...(r.facts ? [["도커", ...factsOf(r.facts)].join(" ")] : [])];
  const notes = (i: number) => (i === 0 ? (r.saved ? [r.saved] : []) : i === 1 ? [...(apart ? [] : found), ...checked] : apart ? found : []);
  const rows: [string, React.ReactNode][] = [
    ["백업 파일", r.file], ["저장 위치", r.where], ...(pc ? [["PC", pc]] as [string, string][] : []), ["복원 위치", r.to && !r.puts.length ? r.to : r.puts.map(({ at }) => <span key={at} data-keep>{at}</span>)], ...(r.dock ? [["도커를 쓴 PC", r.dock], ["프로그램 버전", r.maker], ["백업을 만든 버전", r.made], ["이미지", r.box?.image], ["테스트 컨테이너", r.box?.name]] as [string, string | undefined][] : []),
    r.to ? ["원본 폴더", "그대로 둠"] : ["이전 폴더", r.puts.filter((one) => one.old).map(({ old, bytes: size }) => <span key={old}><span data-keep>{old}</span>{!!size && <b>{` ${bytes(size)}`}</b>}</span>)],
    ["시작", timestamp(r.at)], ["시작한 사람", r.by],
  ];
  return (
    <div className={`${styles.detail} ${own.detail}`}>
      <section>
        <h4>진행 단계</h4>
        <ol className={styles.line}>{partsNow(r.steps).map(({ name, its, bad, skipped, ms }, i) => (
          <li key={name} data-r={its.length && !skipped ? bad ?? "ok" : undefined}>
            <span className={styles.node}>{its.length > 0 && !skipped && <Mark of={bad ?? "ok"} />}</span>
            <div><b>{name}</b><small>{skipped ? "건너뜀" : its.length ? [...notes(i), bad ? r.message : ""].filter(Boolean).map((text) => <span key={text}>{text}</span>) : NONE}</small></div>
            <time>{its.length && !skipped ? time(its[0].at) : NONE}</time><em>{ms ? took(ms) : NONE}</em>
          </li>
        ))}</ol>
      </section>
      <section><h4>복원 정보</h4><dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd data-keep>{(Array.isArray(value) ? value.length > 0 && value : value) || "없음"}</dd></div>)}</dl></section>
    </div>
  );
}

function Row({ r, name, pc, open, onOpen }: { r: Rec; name: string; pc?: string; open: boolean; onOpen: () => void }) {
  return (
    <li className={styles.rec} data-kind={r.type} data-r={r.result} data-open={open || undefined}>
      <button type="button" aria-expanded={open} onClick={onOpen}>
        <time dateTime={r.at}>{timestamp(r.at)}</time>
        <span className={styles.end}><span className={styles.mark} data-r={r.result}><Mark of={r.result} /></span><em>{WORD[r.result]}</em></span>
        <span className={styles.kind}><Icon type={r.type} /></span>
        <span className={styles.who}><b data-keep>{name}</b><small>{pc && <span>{pc}</span>}<span>{r.where || NONE}</span></small></span>
        <span className={styles.how}><b data-keep>{r.puts.length ? r.puts.map(({ at }) => at).join(", ") : r.file ?? NONE}</b><small>{r.message || r.file || NONE}</small></span>
        <span className={styles.much}><b>{r.size ? bytes(r.size) : NONE}</b><small>복원한 용량</small></span>
        <span className={styles.duration}><b>{took(r.steps.reduce((n, s) => n + s.ms, 0)) || NONE}</b></span>
        <Arrow open={open} />
      </button>
      <Fold open={open} lazy><Detail r={r} pc={pc} /></Fold>
    </li>
  );
}

// All that are listed, also those on the other pages. A folder that was kept stays where it is.
function Clear({ list, records, card, result, again }: { list: PcView[]; records: Rec[]; card: string; result: string; again: () => Promise<unknown> }) {
  const button = useRef<HTMLButtonElement>(null), [asked, setAsked] = useState<Rec[] | null>(null), [busy, setBusy] = useState(false);
  const clear = async () => {
    setBusy(true);
    const parts = list.flatMap(({ id }) => { const its = asked!.filter((r) => r.pc === id); return its.length ? [{ id, until: Math.max(...its.map((r) => Date.parse(r.at) + r.durationMs)) }] : []; });
    const problems = (await Promise.all(parts.map(({ id, until }) => ask(at(id, "/api/restores"), "DELETE", { card, result, until }).then(() => "", (e: Error) => e.message)))).filter(Boolean);
    await again();
    setBusy(false);
    setAsked(null);
    if (button.current && problems.length) explain(button.current, problems[0]);
  };
  const reason = busy ? "삭제 중" : !may("delete") ? "삭제 권한 없음" : !records.length ? "복원 기록 없음" : "";
  return <>
    <button type="button" ref={button} aria-haspopup="dialog" aria-expanded={!!asked} {...block(reason, busy)} onClick={() => setAsked(records)}><Sign of="remove" />복원 기록 삭제</button>
    {asked && <Bubble frame={button} at="" confirm="복원 기록 삭제" onClose={() => { if (!busy) setAsked(null); }}>
      <div className={styles.confirm}>
        <strong>{`${count(asked.length)}개 삭제?`}</strong>
        <button type="button" {...block(busy && "삭제 중", busy)} onClick={() => setAsked(null)}>취소</button>
        <button type="button" {...block(busy && "삭제 중", busy)} onClick={clear}>{busy ? "삭제 중" : "확인"}</button>
      </div>
    </Bubble>}
  </>;
}

function Summary({ records, loaded }: { records: Rec[]; loaded: boolean }) {
  const of = (result: RestoreResult) => records.filter((r) => r.result === result), all = records.length, ok = of("ok").length, failed = ok + of("failed").length;
  const end = (n: number) => `${all ? (n / all) * 100 : 0}%`, last = (its: Rec[]) => (its[0] ? `마지막: ${time(its[0].at)}` : NONE);
  return (
    <dl className={`${styles.sums} ${own.sums}`}>
      <div className={styles.rate}><dt>성공</dt><dd><span style={{ "--test-success": end(ok), "--test-failure": end(failed), "--test-skip": end(failed), "--test-end": end(all) } as React.CSSProperties}><b>{loaded ? <>{count(ok)}<small>/{count(all)}</small></> : NONE}</b></span></dd></div>
      <div><dt>복원 횟수</dt><dd><b>{loaded ? count(all) : NONE}</b><small>{last(records)}</small></dd></div>
      {RESULTS.map((which) => { const its = of(which); return <div key={which} data-r={which} data-any={its.length > 0 || undefined}><dt><i aria-hidden="true" />{WORD[which]}</dt><dd><b>{loaded ? count(its.length) : NONE}</b><small>{last(its)}</small></dd></div>; })}
    </dl>
  );
}

// Backups put back to where they came from: what runs, and every restore there ever was. Not for virtual cards, which have no folder.
export default function RestoreTab({ list, jobs: every, pcOf, onOpen, label }: { onOpen: React.ComponentProps<typeof RestoreStage>["onOpen"]; list: PcView[]; jobs: JobView[]; pcOf?: (job: { pc?: string }) => string; label: string }) {
  const { by, look } = useRestores(list, every.filter((job) => job.drilling).map(({ id }) => id).join()); // one that is over left a record
  const [picked, setPicked] = useState(lastCard), [card, setCard] = useState(""), [result, setResult] = useState<RestoreResult | "">(""), [page, setPage] = useState(1), [open, setOpen] = useState("");
  const jobs = useMemo(() => every.filter((job) => !job.id.startsWith(OURS)), [every]), loaded = by.size > 0 || !list.length;
  const liveOf = (job?: JobView): RestoreLive | undefined => { const now = job && by.get(job.pc ?? "")?.now; return now && now.job === job.id ? now : undefined; };
  const keyed = (job: JobView) => keyOf(job.pc, job.id), known = new Map(jobs.map((job) => [keyed(job), job]));
  // Until one is chosen: the one that runs, or the first that can be restored.
  const job = jobs.find((one) => one.id === picked) ?? jobs.find(liveOf) ?? (loaded ? jobs.find((one) => !cannot(one)) ?? jobs[0] : undefined);
  const all = useMemo(() => [...by].flatMap(([pc, { records }]) => records.map((r): Rec => ({ ...r, pc }))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), [by]);
  const nameFor = (r: Rec) => nameOf(known.get(keyOf(r.pc, r.job)) ?? r);
  const cards = [...new Map(all.map((r) => [keyOf(r.pc, r.job), { id: keyOf(r.pc, r.job), name: nameFor(r), type: r.type, pc: r.pc, pcName: pcOf?.(r) }])).values()];
  const chosen = cards.some(({ id }) => id === card) ? card : "", its = chosen ? all.filter((r) => keyOf(r.pc, r.job) === chosen) : all, shown = result ? its.filter((r) => r.result === result) : its;
  const pages = Math.max(1, Math.ceil(shown.length / TEST_ROWS)), now = Math.min(page, pages);
  return (
    <section className={styles.drills} aria-label={label} aria-busy={!loaded}>
      <RestoreStage key={job ? keyed(job) : ""} jobs={jobs} job={job} live={liveOf(job)} tests={by.get(job?.pc ?? "")?.tests} waits={!!job && !!by.get(job.pc ?? "")?.waits?.includes(job.id)} records={job ? by.get(job.pc ?? "")?.records ?? [] : []} fault={job && by.get(job.pc ?? "")?.fault} pcOf={pcOf} onPick={setPicked} onOpen={onOpen} again={look} />
      <h2 className={styles.head}>복원 기록
        <CardPicker className={styles.filter} cards={cards} value={chosen} empty="전체 백업 카드" onPick={(next) => { setCard(next); setPage(1); }} />
      </h2>
      <Summary records={its} loaded={loaded} />
      <div className={styles.list}>
        <h3>복원 기록
          <span className={styles.results} role="group" aria-label="복원 결과">{(["", ...RESULTS] as const).map((which) => <button key={which} type="button" aria-pressed={result === which} onClick={() => { setResult(which); setPage(1); }}>{which ? WORD[which] : "전체"}</button>)}</span>
          <Clear list={list} records={shown} card={chosen ? (JSON.parse(chosen) as string[])[1] : ""} result={result} again={look} />
        </h3>
        <ol data-paged={shown.length > TEST_ROWS || undefined}>{shown.slice((now - 1) * TEST_ROWS, now * TEST_ROWS).map((r) => <Row key={r.id} r={r} name={nameFor(r)} pc={pcOf?.(r)} open={open === r.id} onOpen={() => setOpen(open === r.id ? "" : r.id)} />)}</ol>
        <PageNumbers page={now} pages={pages} onPage={setPage} />
      </div>
    </section>
  );
}