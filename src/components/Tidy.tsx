import { block, buttonState } from "./explain";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskView } from "@/lib/disks";
import { goes, type Rule, scoped, tooOld, type Where, yearsAgo } from "@/lib/keep";
import type { Preview } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { language, tr } from "@/i18n";
import { ask } from "./ask";
import base from "./Backups.module.css";
import { bytes } from "./format";
import { Sign } from "./Icon";
import { at, may } from "./me";
import { Count, idsOf } from "./Retention";
import Steady from "./Steady";
import styles from "./Tidy.module.css";

// Deletes old backups on the PCs that are chosen above: what is older than some years, or all but the newest few at each store. Just as chosen, without exceptions.
// What is counted here is only shown. The server looks at everything anew, first when it is asked, and before every single one that it deletes.
type Part = { pc: PcView; ids: string[]; preview?: Preview; problem?: string };
type Sum = { files: number; size: number | null; skipped: number };
const NONE = "\u00a0", AGAIN = 4000, POLL = 700, ALL = 1_000_000; // ms until it is asked again while something is still being measured; ms between looks at how far it is; more than there can be
const n = (many: number) => many.toLocaleString(language);
const ruleOf = (by: "years" | "count", value: number): Rule => (by === "years" ? { before: yearsAgo(value) } : { n: value });

async function look(list: PcView[], jobs: JobView[], rule: Rule, where: Where): Promise<Part[]> {
  return Promise.all(list.map(async (pc): Promise<Part> => {
    const part = { pc, ids: idsOf(pc, jobs) };
    if (!pc.online) return { ...part, problem: "연결 끊김" };
    try {
      const preview = await ask<Preview>(at(pc.id, "/api/disks/retention/preview"), "POST", { ...rule, ids: part.ids, where, free: true });
      // An older version goes by a rule of its own.
      if (!preview?.free || preview.where !== where || !scoped(preview.token, where)) throw new Error(tooOld);
      return { ...part, preview };
    } catch (e) { return { ...part, problem: (e as Error).message }; }
  }));
}

const problems = (parts: Part[]) => [...new Set(parts.flatMap(({ pc, problem }) => (problem ? [parts.length > 1 ? (pc.name || "이 PC") + ": " + problem : problem] : [])))];

const sumOf = (parts: Part[], jobs: JobView[], rule?: Rule): Sum => {
  const cards = parts.flatMap(({ pc, preview }) => (preview?.cards ?? []).map((card) => ({ card, pc })));
  const files = cards.flatMap(({ card }) => (rule && !card.reason ? [...card.keep, ...card.remove].filter((f, i) => goes(f.at, i, rule)) : card.remove));
  return {
    files: files.length,
    size: files.some((f) => typeof f.bytes !== "number") ? null : files.reduce((sum, f) => sum + f.bytes!, 0),
    skipped: cards.filter(({ card, pc }) => card.reason && jobs.find((j) => j.id === card.id && (j.pc ?? "") === pc.id)?.method !== "sync").length,
  };
};

type Props = { list: PcView[]; jobs: JobView[]; parts?: Part[]; where: Where; busy: boolean; onBusy: (busy: boolean) => void; onProblem: (text: string) => void; onDone: () => void };
function Line({ by, list, jobs, parts, where, busy, onBusy, onProblem, onDone }: Props & { by: "years" | "count" }) {
  const [value, setValue] = useState("1");
  const [asks, setAsks] = useState<{ parts: Part[]; sum: Sum; rule: Rule } | null>(null); // what goes, once it was asked for
  const [step, setStep] = useState<"" | "looks" | "goes">("");
  const [said, setSaid] = useState("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const chosen = Math.max(1, Number(value) || 1), lacks = !may("delete");
  const now = asks?.sum ?? (parts?.some((part) => part.preview) && sumOf(parts, jobs, ruleOf(by, chosen)));
  const skipped = (sum: Sum) => (sum.skipped ? [`백업 카드 ${n(sum.skipped)}개 확인 불가`] : []);
  const change = (next: string) => { setAsks(null); setSaid(""); onProblem(""); setValue(next); };

  const press = async () => {
    if (lacks) return;
    setStep("looks");
    setSaid("");
    onBusy(true);
    const rule = ruleOf(by, chosen), its = await look(list, jobs, rule, where);
    onBusy(false);
    if (left.current) return;
    const sum = sumOf(its, jobs);
    onProblem([...problems(its), ...skipped(sum)].join(" · "));
    if (sum.files) setAsks({ parts: its, sum, rule }); else if (its.some((part) => part.preview)) setSaid("지울 파일 없음");
    setStep("");
  };
  const apply = async () => {
    if (lacks) return;
    const { parts: its, rule } = asks!;
    let gone = 0, failed = 0;
    const why = new Set<string>();
    setStep("goes");
    onBusy(true);
    await Promise.all(its.map(async ({ pc, ids, preview }) => {
      if (!preview) return;
      const wanted = preview.cards.reduce((sum, card) => sum + card.remove.length, 0);
      if (!wanted) return;
      let done = 0, bad = 0;
      try {
        let task = await ask<TaskView>(at(pc.id, "/api/disks/retention/apply"), "POST", { ...rule, ids, where, free: true, token: preview.token, confirmed: true });
        for (;;) {
          const rows = task.rows.filter((r) => r.state === "gone").length, wrong = task.rows.filter((r) => r.state === "failed");
          gone += rows - done; failed += wrong.length - bad;
          done = rows; bad = wrong.length;
          for (const r of wrong) if (r.why) why.add(r.why);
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
    setSaid([`${n(gone)}개 삭제 완료`, failed && `${n(failed)}개 실패`].filter(Boolean).join(" · "));
    onProblem([...why, ...problems(its), ...skipped(sumOf(its, jobs))].join(" · "));
  };
  const name = by === "years" ? "보관할 햇수" : "보관할 개수", off = busy;
  const [start, end] = tr(by === "years" ? "최근{0}년 것만 남기기" : "저장소별 최근{0}개만 남기기").split("{0}");
  const count = <Count value={value} name={name} disabled={off || !!step} onChange={change} />;
  return (
    <div>
      <p className={styles.what}>{start}{count}{end}</p>
      <p className={styles.sum} role="status">{said ? <b>{said}</b> : now ? <><b>{`${n(now.files)}개`}</b>{now.size !== null && <span> {bytes(now.size)}</span>}</> : NONE}</p>
      <div className={styles.acts}>{asks ? <>
        <button type="button" {...buttonState(step === "goes" && "삭제 중", "busy")} onClick={() => setAsks(null)}>취소</button>
        <button type="button" className={base.primary} {...block(step === "goes" ? "삭제 중" : busy ? "진행 중" : lacks && "삭제 권한 없음", busy || !!step)} onClick={() => void apply()}><Steady of={["확인", "삭제 중"]} now={step === "goes" ? "삭제 중" : "확인"} /></button>
      </> : <button type="button" className={styles.drop} {...block(off || !!step ? "진행 중" : lacks && "삭제 권한 없음", busy || !!step)} onClick={() => void press()}>삭제</button>}</div>
    </div>
  );
}

type Selection = { list: PcView[]; jobs: JobView[]; again: () => void };
function Group({ list, jobs, where, busy, onBusy, turn, onDone }: Omit<Props, "parts" | "onProblem"> & { turn: number }) {
  const [problem, setProblem] = useState("");
  const [parts, setParts] = useState<Part[]>();
  const now = useRef({ list, jobs });
  useEffect(() => { now.current = { list, jobs }; });
  const key = JSON.stringify([where, list.map((p) => [p.id, p.online]), jobs.map((j) => [j.pc, j.id, j.draft, j.log[0]?.at, j.count, j.stores?.map((s) => s.id)])]);
  useEffect(() => {
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      const its = await look(now.current.list, now.current.jobs, { n: ALL }, where);
      if (left) return;
      setParts(its);
      if (its.some((part) => part.preview?.cards.some((card) => card.keep.some((f) => f.bytes === null)))) timer = setTimeout(go, AGAIN);
    };
    void go();
    return () => { left = true; clearTimeout(timer); };
  }, [key, where, turn]);
  const its = { list, jobs, parts, where, busy, onBusy, onProblem: setProblem, onDone };
  const copies = where === "copies";
  const issues = problem || problems(parts ?? []).join(" · ");
  return (
    <section className={styles.group} aria-label={copies ? "복사 저장소" : "백업 저장소"}>
      <h3><Sign of={copies ? "copy" : "disk"} />{copies ? "복사 저장소" : "백업 저장소"}</h3>
      <Line by="years" {...its} />
      <Line by="count" {...its} />
      {issues && <p role="alert">{issues}</p>}
    </section>
  );
}

export default function Tidy({ list, jobs, again }: Selection) {
  const [busy, setBusy] = useState(false), [turn, setTurn] = useState(0);
  const onDone = useCallback(() => { setTurn((one) => one + 1); again(); }, [again]);
  const withCopies = new Set(jobs.filter((j) => !j.draft && j.stores?.length).map((j) => j.pc ?? ""));
  const copies = list.filter((pc) => withCopies.has(pc.id));
  const group = (where: Where, pcs: PcView[]) => (
    <Group key={JSON.stringify([where, pcs.map((p) => p.id)])} list={pcs} jobs={jobs} where={where} busy={busy} onBusy={setBusy} turn={turn} onDone={onDone} />
  );
  return (
    <section className={styles.pane} aria-label="디스크 관리">
      {group("main", list)}
      {copies.length > 0 && <><hr className={base.storeDivider} />{group("copies", copies)}</>}
    </section>
  );
}
