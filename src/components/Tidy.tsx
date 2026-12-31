import { pollAfter } from "./poll";
import { deleteWait, useTransfers } from "./transfers";
import { explain } from "./explain";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { TaskView } from "@/lib/disks";
import { type Cleanup, dayTicket, scoped, tooOld, type Where, upgrade } from "@/lib/keep";
import type { Listed, Preview } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { language, tr } from "@/i18n";
import { ask } from "./ask";
import CleanupAction from "./CleanupAction";
import base from "./Backups.module.css";
import { at, may } from "./me";
import { idsOf } from "./Retention";
import Bubble from "./Bubble";
import styles from "./Tidy.module.css";

// Deletes old backups on the PCs that are chosen above: what is older than some days, or all but the newest few at each store. Just as chosen, without exceptions.
// What is counted here is only shown. The server looks at everything anew, first when it is asked, and before every single one that it deletes.
type Disk = { spot: string; listed: Listed[] };
type Part = { disk?: Disk; pc: PcView; ids: string[]; preview?: Preview; problem?: string };
type Sum = { files: number; size: number | null; skipped: number };
const AGAIN = 4000, POLL = 700, ALL = 1_000_000; // ms until it is asked again while something is still being measured; ms between looks at how far it is; more than there can be
const n = (many: number) => many.toLocaleString(language);
const ruleOf = (by: "days" | "count", value: number): Cleanup => (by === "days" ? { days: value } : { n: value });

async function look(list: PcView[], jobs: JobView[], rule: Cleanup, where: Where, disk?: Disk): Promise<Part[]> {
  return Promise.all(list.map(async (pc): Promise<Part> => {
    const part = { pc, disk, ids: idsOf(pc, jobs) };
    if (!pc.online) return { ...part, problem: "연결 끊김" };
    try {
      const preview = await ask<Preview>(at(pc.id, "/api/disks/retention/preview"), "POST", { ...rule, ids: part.ids, where, ...disk, free: true });
      if ("days" in rule && !dayTicket(preview?.token, where, rule.days)) throw new Error(upgrade);
      // An older version goes by a rule of its own.
      if (!preview?.free || preview.where !== where || !scoped(preview.token, where) || (disk && (!preview.listed || preview.spot !== disk.spot))) throw new Error(tooOld);
      return { ...part, preview };
    } catch (e) { return { ...part, problem: (e as Error).message }; }
  }));
}

const problems = (parts: Part[]) => [...new Set(parts.flatMap(({ pc, problem }) => (problem ? [parts.length > 1 ? (pc.name || "이 PC") + ": " + problem : problem] : [])))];

function totalOf(parts: Part[], jobs: JobView[]) {
  let total = 0;
  for (const { pc, preview } of parts) {
    if (!preview) return;
    for (const card of preview.cards) {
      if (card.reason && jobs.find((j) => j.id === card.id && (j.pc ?? "") === pc.id)?.method !== "sync") return;
      total += card.keep.length + card.remove.length;
    }
  }
  return total;
}

// A new preview always has a new ticket, even when only the file sizes changed.
const targets = (part: Part) => JSON.stringify(part.preview?.cards.map((card) =>
  [card.id, card.store, card.remove.map((f) => [f.place, f.name, f.at])]));

const sumOf = (parts: Part[], jobs: JobView[]): Sum => {
  const cards = parts.flatMap(({ pc, preview }) => (preview?.cards ?? []).map((card) => ({ card, pc })));
  const files = cards.flatMap(({ card }) => card.remove);
  return {
    files: files.length,
    size: files.some((f) => typeof f.bytes !== "number") ? null : files.reduce((sum, f) => sum + f.bytes!, 0),
    skipped: cards.filter(({ card, pc }) => card.reason && jobs.find((j) => j.id === card.id && (j.pc ?? "") === pc.id)?.method !== "sync").length,
  };
};

type Props = { disk?: Disk; list: PcView[]; jobs: JobView[]; where: Where; busy: boolean; onBusy: (busy: boolean) => void; onProblem: (text: string) => void; onTotal?: (total: number | undefined) => void; onDone: () => void };
type Prompt = { cancel: () => void };
function Line({ by, prompt, disk, list, jobs, where, busy, onBusy, onProblem, onTotal, onDone }: Props & { by: "days" | "count"; prompt?: RefObject<Prompt | null> }) {
  const [value, setValue] = useState(by === "days" ? "365" : "1");
  const [asks, setAsks] = useState<{ parts: Part[]; sum: Sum; rule: Cleanup; jobs: JobView[] } | null>(null); // what goes, once it was asked for
  const [step, setStep] = useState<"" | "looks" | "goes">("");
  const [said, setSaid] = useState("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const transfers = useTransfers();
  const waiting = jobs.filter(j => !j.draft && list.some(pc => pc.id === (j.pc ?? "")) &&
    (disk ? disk.listed.some(item => item.job === j.id) : where === "main" || j.stores?.length))
    .map(j => deleteWait(j, transfers)).find(Boolean);
  const chosen = by === "days" ? Number(value) : Math.max(1, Number(value) || 1), lacks = !may("delete");
  const close = () => {
    if (step === "goes") return;
    if (prompt) prompt.current = null;
    setAsks(null);
  };
  // Sizes may arrive after the preview. Never replace the plan being confirmed.
  useEffect(() => {
    if (!asks || asks.sum.size !== null || step) return;
    let stopped = false;
    const update = async () => {
      const fresh = await look(asks.parts.map(({ pc }) => pc), asks.jobs, asks.rule, where, asks.parts[0]?.disk);
      if (stopped || fresh.some((p, i) => targets(p) !== targets(asks.parts[i]))) return;
      const sum = sumOf(fresh, asks.jobs);
      if (sum.size !== null) setAsks({ ...asks, sum });
      else timer = pollAfter(update, AGAIN);
    };
    let timer = pollAfter(update, AGAIN);
    return () => { stopped = true; timer?.(); };
  }, [asks, step, where]);
  const skipped = (sum: Sum) => (sum.skipped ? [`백업 카드 ${n(sum.skipped)}개 확인 불가`] : []);
  const change = (next: string) => { if (prompt) prompt.current?.cancel(); else setAsks(null); setSaid(""); onProblem(""); setValue(next); };

  const press = async (button: HTMLButtonElement) => {
    if (lacks) return;
    prompt?.current?.cancel();
    if (prompt && asks) return;
    if (disk && !disk.listed.length) { explain(button, "삭제할 파일 없음"); return; }
    setStep("looks");
    setSaid("");
    onBusy(true);
    const rule = ruleOf(by, chosen), its = await look(list, jobs, rule, where, disk);
    onBusy(false);
    if (left.current) return;
    const sum = sumOf(its, jobs);
    onTotal?.(totalOf(its, jobs));
    onProblem([...problems(its), ...skipped(sum)].join(", "));
    if (by === "days" && its.some((p) => p.problem === upgrade)) { setStep(""); return; }
    if (sum.files) {
      if (prompt) prompt.current = { cancel: close };
      setAsks({ parts: its, sum, rule, jobs });
    } else if (its.some((part) => part.preview)) explain(button, "삭제할 파일 없음");
    setStep("");
  };
  const apply = async () => {
    if (lacks) return;
    const { parts: its, rule } = asks!;
    const total = totalOf(its, asks!.jobs);
    let gone = 0, failed = 0;
    const why = new Set<string>();
    if (prompt) prompt.current = null;
    setStep("goes");
    onBusy(true);
    await Promise.all(its.map(async ({ pc, ids, preview, disk }) => {
      if (!preview) return;
      const wanted = preview.cards.reduce((sum, card) => sum + card.remove.length, 0);
      if (!wanted) return;
      let done = 0, bad = 0;
      try {
        let task = await ask<TaskView>(at(pc.id, "/api/disks/retention/apply"), "POST", { ...rule, ids, where, ...disk, free: true, token: preview.token, confirmed: true });
        for (;;) {
          const rows = task.rows.filter((r) => r.state === "gone").length, wrong = task.rows.filter((r) => r.state === "failed");
          gone += rows - done; failed += wrong.length - bad;
          done = rows; bad = wrong.length;
          for (const r of wrong) if (r.why) why.add(r.why);
          if (!left.current && total !== undefined) onTotal?.(total - gone);
          if (!left.current) setSaid(`${n(gone)}개 삭제됨`);
          if (task.over) break;
          await new Promise((resolve) => setTimeout(resolve, POLL));
          task = await ask<TaskView>(at(pc.id, `/api/disks/task/${task.id}`));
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
  const sentence = chosen === 1 ? tr(pattern.replace("{0}", " 1")).replace("1", "{0}") : tr(pattern);
  return (
    <CleanupAction inline={!!disk} waiting={waiting} rule={days ? "days" : "store"} sentence={sentence} name={name} value={value}
      busy={busy} step={step} said={said} sum={asks?.sum} change={change} press={press} apply={apply} close={close} />
  );
}

export function ManageDisk({ frame, pc, jobs, disk, title, onDone, onClose }: {
  frame: RefObject<HTMLElement | null>;
  pc: PcView; jobs: JobView[]; disk: Disk; title: string; onDone: () => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const prompt = useRef<Prompt | null>(null);
  const dismiss = () => {
    if (busy) return;
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && panel.current?.contains(field)) field.blur();
    else if (prompt.current) prompt.current.cancel();
    else onClose();
  };
  const actions = { list: [pc], jobs, disk, prompt, busy, onBusy: setBusy, onProblem: setProblem, onDone };
  return (
    <Bubble frame={frame} followSize onClose={dismiss}>
      <div className={`${styles.group} ${styles.manage}`} ref={panel} role="dialog" aria-label={title}>
        <Line by="days" where="spot" {...actions} />
        <Line by="count" where="spot" {...actions} />
        {problem && <p role="alert">{problem}</p>}
      </div>
    </Bubble>
  );
}

type Selection = { list: PcView[]; jobs: JobView[]; turn: number; again: () => void };
function Group({ list, jobs, where, busy, onBusy, turn, onDone }: Omit<Props, "onProblem" | "onTotal"> & { turn: number }) {
  const [problem, setProblem] = useState("");
  const [summary, setSummary] = useState<{ scope: string; total?: number; issues: string }>();
  const revision = useRef(0);
  const scope = JSON.stringify([list.map((p) => [p.id, p.online]), jobs.map((j) => [j.pc, j.id, j.draft, j.stores?.map((s) => s.id)])]);
  const now = useRef({ list, jobs });
  useEffect(() => { now.current = { list, jobs }; });
  const key = JSON.stringify(jobs.map((j) => [j.log[0]?.at, j.count]));
  useEffect(() => {
    let left = false;
    const id = revision.current;
    const snapshot = now.current;
    void look(snapshot.list, snapshot.jobs, { n: ALL }, where).then((parts) => {
      if (!left && id === revision.current) setSummary({ scope, total: totalOf(parts, snapshot.jobs), issues: problems(parts).join(", ") });
    });
    return () => { left = true; };
  }, [scope, key, where, turn]);
  const onTotal = (total: number | undefined) => {
    revision.current++;
    setSummary({ scope, total, issues: "" });
  };
  const its = { list, jobs, where, busy, onBusy, onProblem: setProblem, onTotal, onDone };
  const current = summary?.scope === scope ? summary : undefined;
  const [name, unit] = tr(where === "copies" ? "영구 저장소 파일 {0}개" : "백업 저장소 파일 {0}개").split("{0}");
  const issues = problem || current?.issues;
  return (
    <section className={styles.group} aria-label={name.trim()}>
      <span className={styles.storeName} aria-live="polite">{name}<span>{current?.total !== undefined && n(current.total) + unit}</span></span>
      <Line by="days" {...its} />
      <Line by="count" {...its} />
      {issues && <p role="alert">{issues}</p>}
    </section>
  );
}

export default function Tidy({ list, jobs, again, turn }: Selection) {
  const [busy, setBusy] = useState(false);
  const withCopies = new Set(jobs.filter((j) => !j.draft && j.stores?.length).map((j) => j.pc ?? ""));
  const copies = list.filter((pc) => withCopies.has(pc.id));
  const group = (where: Where, pcs: PcView[]) => (
    <Group key={JSON.stringify([where, pcs.map((p) => p.id)])} list={pcs} jobs={jobs} where={where} busy={busy} onBusy={setBusy} turn={turn} onDone={again} />
  );
  return (
    <section className={styles.pane} aria-label="파일 정리">
      {group("main", list)}
      {copies.length > 0 && <><hr className={base.storeDivider} />{group("copies", copies)}</>}
    </section>
  );
}
