import { OURS } from "@/lib/virtual-id";
import { pollAfter } from "./poll";
import { deleteWait, useTransfers } from "./transfers";
import { explain } from "./explain";
import { type RefObject, useEffect, useRef, useState } from "react";
import { type Cleanup, allPrefix, validDays, dayTicket, scoped, tooOld, type Where, upgrade } from "@/lib/keep";
import type { Listed } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { language, tr } from "@/i18n";
import { ask } from "./ask";
import { type Said, lookAtTask, startTask, sumsOf } from "./cleanup-sums";
import CleanupAction from "./CleanupAction";
import { type Cleanup as Going, forgetCleanup, startCleanup, stopCleanup, useCleanup } from "./cleanups";
import base from "./Backups.module.css";
import { at, may, pcNameOf } from "./me";
import { idsOf } from "./Retention";
import Bubble from "./Bubble";
import StoreRole from "./StoreRole";
import styles from "./Tidy.module.css";

// Deletes old backups on the PCs that are chosen above: what is older than some days, or all but the newest few at each store. Just as chosen, without exceptions.
// What is counted here is only shown. The server looks at everything anew, first when it is asked, and before every single one that it deletes.
type Disk = { spot: string; cards: string[]; listed?: Listed[] }; // cards: those with something there; listed: every file the page lists there, told with what is asked for
type Part = { disk?: Disk; pc: PcView; ids: string[]; preview?: Said; problem?: string };
type Sum = { files: number; size: number | null; skipped: number };
const AGAIN = 4000, POLL = 700; // ms until it is asked again while something is still being measured; ms between looks at how far it is
const n = (many: number) => many.toLocaleString(language);
type By = "days" | "count" | "all";
const ruleOf = (by: By, value: number): Cleanup => (by === "all" ? { all: true } : by === "days" ? { days: value } : { n: value });

async function look(list: PcView[], jobs: JobView[], rule: Cleanup, where: Where, disk?: Disk, counts = false): Promise<Part[]> {
  return Promise.all(list.map(async (pc): Promise<Part> => {
    const part = { pc, disk, ids: idsOf(pc, jobs) };
    if (!pc.online) return { ...part, problem: "연결 끊김" };
    try {
      const preview = await ask<Said>(at(pc.id, "/api/disks/retention/preview"), "POST", { ...rule, ids: part.ids, where, ...(disk && { spot: disk.spot, listed: disk.listed }), free: true, sums: true, ...(counts && { counts }) });
      if (counts && preview?.token === "" && preview.free && preview.where === where && "sums" in preview) return { ...part, preview };
      if ("all" in rule && !preview?.token?.startsWith(allPrefix(where))) throw new Error(upgrade);
      if ("days" in rule && !dayTicket(preview?.token, where, rule.days)) throw new Error(upgrade);
      // An older version goes by a rule of its own.
      if (!preview?.free || preview.where !== where || !scoped(preview.token, where) || (disk && (!preview.listed || preview.spot !== disk.spot))) throw new Error(tooOld);
      return { ...part, preview };
    } catch (e) { return { ...part, problem: (e as Error).message }; }
  }));
}

const problems = (parts: Part[]) => [...new Set(parts.flatMap(({ pc, problem }) => (problem ? [parts.length > 1 ? (pc.name || "이 PC") + ": " + problem : problem] : [])))];

// Folders that are kept equal are always left out: nothing is wrong with them.
const partSums = ({ pc, preview }: Part, jobs: JobView[]) => preview && sumsOf(preview, (id) => jobs.find((j) => j.id === id && (j.pc ?? "") === pc.id)?.method === "sync");
function totalOf(parts: Part[], jobs: JobView[]) {
  let total = 0;
  for (const part of parts) {
    const sums = partSums(part, jobs);
    if (!sums || sums.lost) return;
    total += sums.kept + sums.files;
  }
  return total;
}

// A new preview always has a new ticket, even when only the file sizes changed.
const targets = (part: Part, jobs: JobView[]) => partSums(part, jobs)?.mark;

const sumOf = (parts: Part[], jobs: JobView[]): Sum => {
  const all = parts.flatMap((part) => partSums(part, jobs) ?? []);
  return { files: all.reduce((n, one) => n + one.files, 0), size: all.some((one) => one.size === null) ? null : all.reduce((n, one) => n + one.size!, 0), skipped: all.reduce((n, one) => n + one.lost, 0) };
};

const skipped = (sum: Sum) => (sum.skipped ? [`백업 카드 ${n(sum.skipped)}개 확인 불가`] : []);
function numbers(parts: Part[], jobs: JobView[]) {
  const sums = parts.flatMap((part) => partSums(part, jobs) ?? []);
  if (!sums.length) return;
  const files = sums.reduce((n, one) => n + one.files, 0), kept = sums.reduce((n, one) => n + one.kept, 0);
  return { total: files + kept, files, kept };
}

function useCounts(by: By, where: Where, scope: string, list: PcView[], jobs: JobView[]) {
  const [value, setValue] = useState(by === "days" ? "365" : "1");
  const [result, setResult] = useState<{ scope: string; counts: ReturnType<typeof numbers>; issues: string[] }>();
  const now = useRef({ list, jobs });
  useEffect(() => { now.current = { list, jobs }; });
  useEffect(() => {
    if (!/^\d+$/.test(value) || (by === "days" ? !validDays(Number(value)) : !Number(value))) return;
    let left = false;
    const snapshot = now.current;
    void look(snapshot.list, snapshot.jobs, ruleOf(by, Number(value)), where, undefined, true).then((parts) => {
      if (left) return;
      setResult({ scope, counts: numbers(parts, snapshot.jobs), issues: [...problems(parts), ...skipped(sumOf(parts, snapshot.jobs))] });
    });
    return () => { left = true; };
  }, [scope, where, by, value]);
  const current = result?.scope === scope ? result : undefined;
  const change = (next: string) => {
    if (next === value) return;
    setValue(next);
    setResult(undefined);
  };
  return { value, setValue: change, counts: current?.counts, total: current?.counts?.total, issues: current?.issues ?? [] };
}

type Props = { disk?: Disk; list: PcView[]; jobs: JobView[]; where: Where; busy: boolean; onBusy: (busy: boolean) => void; onProblem: (text: string) => void; onTotal?: (total: number | undefined) => void; onDone: () => void };
type Prompt = { cancel: () => void };
// title, going, onClose: only in the bubble of one disk, where it goes on when that is closed.
type Own = { title: string; going?: Going; gather: () => Promise<Listed[]>; onClose: () => void };
function Line({ by, live, prompt, own, disk, list, jobs, where, busy, onBusy, onProblem, onTotal, onDone }: Props & { by: By; live?: ReturnType<typeof useCounts>; prompt?: RefObject<Prompt | null>; own?: Own }) {
  const going = own?.going?.by === by ? own.going : undefined;
  const [local, setLocal] = useState(going && !going.over ? going.value : by === "days" ? "365" : "1");
  const { value, setValue } = live ?? { value: local, setValue: setLocal };
  const [asks, setAsks] = useState<{ parts: Part[]; sum: Sum; rule: Cleanup; jobs: JobView[] } | null>(null); // what goes, once it was asked for
  const [step, setStep] = useState<"" | "looks" | "goes">("");
  const [said, setSaid] = useState("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const transfers = useTransfers();
  const waiting = jobs.filter(j => !j.draft && list.some(pc => pc.id === (j.pc ?? "")) &&
    (disk ? disk.cards.includes(j.id) : where === "main" || j.stores?.length))
    .map(j => deleteWait(j, transfers)).find(Boolean);
  const chosen = by === "days" ? Number(value) : Math.max(1, Number(value) || 1), lacks = !may("delete");
  const close = () => {
    if (step === "goes") return;
    if (prompt) prompt.current = null;
    setAsks(null);
  };
  // Sizes may arrive after the preview. Never replace the plan being confirmed.
  useEffect(() => {
    if (!asks || "all" in asks.rule || asks.sum.size !== null || step) return;
    let stopped = false;
    const update = async () => {
      const fresh = await look(asks.parts.map(({ pc }) => pc), asks.jobs, asks.rule, where, asks.parts[0]?.disk);
      if (stopped || fresh.some((p, i) => targets(p, asks.jobs) !== targets(asks.parts[i], asks.jobs))) return;
      const sum = sumOf(fresh, asks.jobs);
      if (sum.size !== null) setAsks({ ...asks, sum });
      else timer = pollAfter(update, AGAIN);
    };
    let timer = pollAfter(update, AGAIN);
    return () => { stopped = true; timer?.(); };
  }, [asks, step, where]);
  const change = (next: string) => { if (prompt) prompt.current?.cancel(); else setAsks(null); setSaid(""); onProblem(""); setValue(next); };

  const press = async (button: HTMLButtonElement) => {
    if (lacks) return;
    prompt?.current?.cancel();
    if (prompt && asks) return;
    setStep("looks");
    setSaid("");
    onBusy(true);
    const rule = ruleOf(by, chosen);
    let listed: Listed[] | undefined, its: Part[] = [];
    try {
      listed = await own?.gather();
      if (!disk || listed?.length) its = await look(list, jobs, rule, where, disk && { ...disk, listed });
    } catch (e) { its = [{ pc: list[0], ids: [], problem: (e as Error).message }]; }
    onBusy(false);
    if (left.current) return;
    if (disk && listed && !listed.length) { setStep(""); explain(button, "삭제할 파일 없음"); return; }
    const sum = sumOf(its, jobs);
    onTotal?.(totalOf(its, jobs));
    onProblem([...problems(its), ...skipped(sum)].join(", "));
    if (by !== "count" && its.some((p) => p.problem === upgrade)) { setStep(""); return; }
    if (sum.files) {
      if (prompt) prompt.current = { cancel: close };
      setAsks({ parts: its, sum, rule, jobs });
    } else if (its.some((part) => part.preview)) explain(button, "삭제할 파일 없음");
    setStep("");
  };
  const apply = async () => {
    if (lacks) return;
    const { parts: its, rule } = asks!;
    if (own && by !== "all") {
      const [{ pc, ids, preview, disk }] = its;
      if (prompt) prompt.current = null;
      startCleanup({ pc: pc.id, pcName: pc.name || pcNameOf(pc.id), spot: disk!.spot, title: own.title, by, value: String(chosen), files: asks!.sum.files, size: asks!.sum.size, note: skipped(asks!.sum), body: { ...rule, ids, where, spot: disk!.spot, listed: disk!.listed!, token: preview!.token }, onDone });
      return own.onClose();
    }
    const total = totalOf(its, asks!.jobs);
    let gone = 0, failed = 0;
    const why = new Set<string>();
    if (prompt) prompt.current = null;
    setStep("goes");
    onBusy(true);
    await Promise.all(its.map(async (part) => {
      const { pc, ids, preview, disk } = part;
      if (!preview) return;
      const wanted = partSums(part, asks!.jobs)!.files;
      if (!wanted) return;
      let done = 0, bad = 0;
      try {
        let task = await startTask(pc.id, { ...rule, ids, where, ...(disk && { spot: disk.spot, listed: disk.listed }), free: true, token: preview.token, confirmed: true });
        for (;;) {
          gone += task.gone - done; failed += task.failed - bad;
          done = task.gone; bad = task.failed;
          for (const one of task.why) why.add(one);
          if (!left.current && total !== undefined) onTotal?.(total - gone);
          if (!left.current) setSaid(`${n(gone)}개 삭제됨`);
          if (task.over) break;
          await new Promise((resolve) => setTimeout(resolve, POLL));
          task = await lookAtTask(pc.id, task);
        }
      } catch (e) { failed += wanted - done - bad; why.add((e as Error).message); }
    }));
    onBusy(false);
    onDone();
    if (left.current) return;
    setAsks(null);
    setStep("");
    setSaid([`${n(gone)}개 삭제 완료`, failed && `${n(failed)}개 실패`].filter(Boolean).join("\u2002"));
    onProblem([...why, ...problems(its), ...skipped(sumOf(its, jobs))].join(", "));
  };
  const days = by === "days", name = days ? "보관할 일수" : "보관할 개수";
  const pattern = days ? "최근{0}일 이내 파일만 남기고 모두 삭제" : disk ? "최근 파일{0}개만 남기고 모두 삭제" : "저장소별 최근 파일{0}개만 남기고 모두 삭제";
  const sentence = by === "all" ? tr("모두 삭제") : chosen === 1 ? tr(pattern.replace("{0}", " 1")).replace("1", "{0}") : tr(pattern);
  const counts = asks && live ? numbers(asks.parts, asks.jobs) : live?.counts;
  const action = (
    <CleanupAction resetToOne={!!live && by === "count"} inline={!!disk} waiting={waiting} rule={by === "all" ? "all" : days ? "days" : "store"} sentence={sentence} name={name} value={value}
      busy={busy} step={going && !going.over ? "goes" : step} said={going ? going.said : said} sum={going && !going.over ? going : asks?.sum} change={change} press={press} apply={apply} close={close}
      going={going && !going.over ? { stop: (button) => void stopCleanup(going.pc, going.spot).catch((e: Error) => { if (button.isConnected) explain(button, e.message); }), leave: own!.onClose } : undefined} />
  );
  if (!live) return action;
  return (
    <div className={styles.measured}>
      {action}
      <div className={styles.counts}>
        {counts && <>
          <span>전체 <b>{tr("{0}개").replace("{0}", n(counts.total))}</b></span>
          <span>삭제 <b>{tr("{0}개").replace("{0}", n(counts.files))}</b></span>
          <span>남음 <b>{tr("{0}개").replace("{0}", n(counts.kept))}</b></span>
        </>}
      </div>
    </div>
  );
}

export function ManageDisk({ frame, pc, jobs, disk, gather, title, onDone, onClose }: {
  frame: RefObject<HTMLElement | null>;
  pc: PcView; jobs: JobView[]; disk: Disk; gather: () => Promise<Listed[]>; title: string; onDone: () => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const prompt = useRef<Prompt | null>(null);
  const going = useCleanup(pc.id, disk.spot), runs = !!going && !going.over;
  const dismiss = () => {
    if (runs) return onClose();
    if (busy) return;
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && panel.current?.contains(field)) field.blur();
    else if (prompt.current) prompt.current.cancel();
    else onClose();
  };
  const actions = { list: [pc], jobs, disk, prompt, busy: busy || runs, onBusy: setBusy, onProblem: (text: string) => { forgetCleanup(pc.id, disk.spot); setProblem(text); }, onDone, own: { title, going, gather, onClose } };
  const issues = going ? going.problem : problem;
  return (
    <Bubble frame={frame} followSize onClose={dismiss}>
      <div className={`${styles.group} ${styles.manage}`} ref={panel} role="dialog" aria-label={title}>
        <Line by="days" where="spot" {...actions} />
        <Line by="count" where="spot" {...actions} />
        {issues && <p role="alert">{issues}</p>}
      </div>
    </Bubble>
  );
}

type Selection = { done?: number; list: PcView[]; jobs: JobView[]; turn: number; again: () => void };
function Group({ done, list, jobs, where, busy, onBusy, turn, onDone }: Omit<Props, "onProblem" | "onTotal"> & { turn: number; done?: number }) {
  const [problem, setProblem] = useState("");
  const [summary, setSummary] = useState<{ scope: string; total?: number }>();
  const scope = JSON.stringify([turn, done, list.map((p) => [p.id, p.online]), jobs.map((j) => [j.pc, j.id, j.draft, j.stores?.map((s) => s.id), j.log[0]?.at, j.count])]);
  const days = useCounts("days", where, scope, list, jobs);
  const count = useCounts("count", where, scope, list, jobs);
  const all = useCounts("all", where, scope, list, jobs);
  const onTotal = (total: number | undefined) => setSummary({ scope, total });
  const its = { list, jobs, where, busy, onBusy, onProblem: setProblem, onTotal, onDone };
  const total = summary?.scope === scope ? summary.total : days.total ?? count.total ?? all.total;
  const [name, unit] = tr("파일 {0}개").split("{0}");
  const issues = problem || [...new Set([...days.issues, ...count.issues, ...all.issues])].join(", ");
  return (
    <section className={styles.group} aria-label={where === "copies" ? "영구 저장소" : "백업 저장소"}>
      <span className={styles.storeName} aria-live="polite"><StoreRole copy={where === "copies"} /> {name}<span>{total !== undefined && n(total) + unit}</span></span>
      <Line by="days" live={days} {...its} />
      <Line by="count" live={count} {...its} />
      <Line by="all" live={all} {...its} />
      {issues && <p role="alert">{issues}</p>}
    </section>
  );
}

export default function Tidy({ done, list, jobs, again, turn }: Selection) {
  const [busy, setBusy] = useState(false);
  const withCopies = new Set(jobs.filter((j) => !j.draft && j.stores?.length).map((j) => j.pc ?? "").concat(list.flatMap(({ id, count }) => (id.startsWith(OURS) && count ? id : []))));
  const copies = list.filter((pc) => withCopies.has(pc.id));
  const group = (where: Where, pcs: PcView[]) => (
    <Group key={JSON.stringify([where, pcs.map((p) => p.id)])} done={done} list={pcs} jobs={jobs} where={where} busy={busy} onBusy={setBusy} turn={turn} onDone={again} />
  );
  return (
    <section className={styles.pane} aria-label="파일 정리">
      {group("main", list)}
      {copies.length > 0 && <><hr className={base.storeDivider} />{group("copies", copies)}</>}
    </section>
  );
}
