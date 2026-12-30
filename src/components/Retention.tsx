import { explain } from "./explain";
import { useEffect, useRef, useState } from "react";
import type { TaskView } from "@/lib/disks";
import { type Rule, scoped, yearsAgo } from "@/lib/keep";
import type { Listed, Preview } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { language, tr } from "@/i18n";
import { ask } from "./ask";
import CleanupAction from "./CleanupAction";
import type { Spot } from "./files-of";
import { Sign } from "./Icon";
import { at, may } from "./me";
import { OURS } from "./pretend-state";
import styles from "./Retention.module.css";
import look from "./Tidy.module.css";

// Keeps the newest files of every card and deletes the rest: in the backup stores and in the copy stores, each by itself. Only what is in the list of the page counts, and at each store by itself.
// What is counted here is only shown. The server looks at everything anew when it is asked and once more when it is confirmed, and refuses when that is not the same.
type Where = "main" | "copies";
// What is only drawn on a real PC is unknown there.
const known = (pc: string, job: string) => pc.startsWith(OURS) || !job.startsWith(OURS);
export const idsOf = (pc: PcView, jobs: JobView[]) => jobs.filter((j) => (j.pc ?? "") === pc.id && !j.draft && known(pc.id, j.id)).map((j) => j.id);
const POLL = 700; // ms between looks at how far it is
const n = (many: number) => many.toLocaleString(language);

export type OneListed = { job: string; spot: Spot };
type Sum = { files: number; size: number | null };
type Part = { pc: PcView; ids: string[]; listed: Listed[]; preview?: Preview; problem?: string };
const sizeOf = (files: { bytes?: number | null }[]): Sum => ({ files: files.length, size: files.some((f) => typeof f.bytes !== "number") ? null : files.reduce((sum, f) => sum + f.bytes!, 0) });

type Props = { list: PcView[]; jobs: JobView[]; listed: OneListed[]; loaded: boolean; busy: boolean; onBusy: (busy: boolean) => void; onProblem: (text: string) => void; again: () => void };
function Line({ where, listed, ...props }: Props & { where: Where }) {
  const copies = where === "copies", title = copies ? "복사 저장소" : "백업 저장소";
  // Both rules see the same visible, deletable files, grouped by PC, card and place.
  const its = listed.filter(({ job, spot }) => spot.copy === copies && !spot.file.no && known(spot.pc, job));
  const groups = [...Map.groupBy(its, ({ job, spot }) => JSON.stringify([spot.pc, job, spot.id])).values()];
  const scope = JSON.stringify([props.list.map((pc) => [pc.id, pc.online]), groups.map((group) => [group[0].spot.pc, group[0].job, group[0].spot.id, group.map(({ spot }) => spot.file.name)])]);
  const shared = { ...props, where, title, groups, scope };
  return (
    <div>
      <h4><Sign of={copies ? "copy" : "disk"} />{title}</h4>
      <div className={styles.actions}>
        <Action {...shared} years={false} />
        <Action {...shared} years />
      </div>
    </div>
  );
}

type ActionProps = Omit<Props, "listed"> & { where: Where; title: string; groups: OneListed[][]; scope: string; years: boolean };
function Action({ where, title, groups, scope, years, list, jobs, loaded, busy, onBusy, onProblem, again }: ActionProps) {
  const [value, setValue] = useState(years ? "2" : "1");
  const [asked, setAsked] = useState<{ key: string; rule: Rule; parts: Part[]; sum: Sum } | null>(null); // what goes, once it was asked for
  const [step, setStep] = useState<"" | "looks" | "goes">("");
  const [told, setTold] = useState({ key: "", text: "" });
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const keep = Math.max(1, Number(value) || 1), lacks = !may("delete");
  const hasOld = years ? groups.length > 0 : groups.some((group) => group.length > keep);
  const key = keep + ":" + scope;
  const now = useRef(key);
  useEffect(() => { now.current = key; });
  const asks = asked && (step === "goes" || asked.key === key) ? asked : null, said = told.key === key || step === "goes" ? told.text : "";
  const several = list.length > 1;
  const nameOf = (pc: PcView, text: string) => (several ? `${pc.name || "이 PC"}: ${text}` : text);

  const blocked = !loaded ? "확인 중" : !hasOld ? "지울 파일 없음" : "";
  const press = async (button: HTMLButtonElement) => {
    if (lacks || blocked) return;
    const rule: Rule = years ? { before: yearsAgo(keep) } : { n: keep };
    setStep("looks");
    setTold({ key: "", text: "" });
    onProblem("");
    onBusy(true);
    const parts = await Promise.all(list.flatMap((pc) => {
      const mine = groups.filter((group) => group[0].spot.pc === pc.id);
      if (!mine.length) return [];
      const part = { pc, ids: idsOf(pc, jobs), listed: mine.map((group): Listed => ({ job: group[0].job, place: group[0].spot.id, names: group.map(({ spot }) => spot.file.name) })) };
      return [ask<Preview>(at(pc.id, "/api/disks/retention/preview"), "POST", { ...rule, ids: part.ids, where, free: true, listed: part.listed }).then((preview): Part => {
        // An older version would count what is not listed, too.
        if (!preview?.listed || !preview.free || preview.where !== where || (years && !scoped(preview.token, where))) throw new Error("이 PC의 대시보드 버전이 낮아 정리할 수 없음");
        return { ...part, preview };
      }).catch((e: Error): Part => ({ ...part, problem: e.message }))];
    }));
    onBusy(false);
    if (left.current) return;
    setStep("");
    const cards = parts.flatMap(({ preview }) => preview?.cards ?? []), lost = cards.filter((card) => card.reason).length, sum = sizeOf(cards.flatMap((card) => card.remove));
    onProblem([...new Set(parts.flatMap(({ pc, problem }) => (problem ? [nameOf(pc, problem)] : []))), ...(lost ? [`백업 카드 ${n(lost)}개 확인 불가`] : [])].join(", "));
    if (now.current !== key) return;
    if (sum.files) setAsked({ key, rule, parts, sum }); else if (parts.some((part) => part.preview)) explain(button, "지울 파일 없음");
  };
  const apply = async () => {
    if (lacks) return;
    const { parts, rule } = asks!;
    let gone = 0, failed = 0;
    const why = new Set<string>();
    setStep("goes");
    onBusy(true);
    await Promise.all(parts.map(async ({ pc, ids, listed, preview }) => {
      const wanted = preview?.cards.reduce((sum, card) => sum + card.remove.length, 0);
      if (!wanted) return;
      let done = 0, bad = 0;
      try {
        let task = await ask<TaskView>(at(pc.id, "/api/disks/retention/apply"), "POST", { ...rule, ids, where, free: true, listed, token: preview!.token, confirmed: true });
        for (;;) {
          const rows = task.rows.filter((r) => r.state === "gone").length, wrong = task.rows.filter((r) => r.state === "failed");
          gone += rows - done; failed += wrong.length - bad;
          done = rows; bad = wrong.length;
          for (const r of wrong) if (r.why) why.add(r.why);
          if (!left.current) setTold({ key, text: `${n(gone)}개 삭제됨` });
          if (task.over) break;
          await new Promise((resolve) => setTimeout(resolve, POLL));
          task = await ask<TaskView>(at(pc.id, `/api/disks/task/${task.id}`));
        }
      } catch (e) { failed += wanted - done - bad; why.add(nameOf(pc, (e as Error).message)); }
    }));
    onBusy(false);
    again();
    if (left.current) return;
    setAsked(null);
    setStep("");
    setTold({ key: DONE, text: [`${n(gone)}개 삭제됨`, failed && `${n(failed)}개 실패`].filter(Boolean).join("\u2002") });
    onProblem([...why].join(", "));
  };
  const change = (next: string) => { setAsked(null); onProblem(""); setTold({ key: "", text: "" }); setValue(next); };
  const done = told.key === DONE && !asks ? told.text : "";
  const sentence = years
    ? (keep === 1 ? tr("최근 1년 이내 파일만 남기고 모두 삭제").replace("1", "{0}") : tr("최근{0}년 이내 파일만 남기고 모두 삭제"))
    : (keep === 1 ? tr("최근 1개만 남기고 삭제").replace("1", "{0}") : tr("최근{0}개만 남기고 삭제"));
  const close = () => { if (step !== "goes") setAsked(null); };
  return (
    <CleanupAction rule={years ? "years" : "store"} sentence={sentence} name={years ? `${title} 보관할 햇수` : `${title} 보관할 개수`} value={value}
      busy={busy} step={step} blocked={blocked} said={done || said} sum={asks?.sum}
      change={change} press={press} apply={apply} close={close} />
  );
}
const DONE = "done"; // how the last one went stays until something is chosen or pressed

export default function Retention(props: { list: PcView[]; jobs: JobView[]; listed: OneListed[]; loaded: boolean; again: () => void }) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const its = { ...props, busy, onBusy: setBusy, onProblem: setProblem };
  return (
    <section className={`${look.pane} ${styles.pane}`} aria-label="파일 관리">
      <Line where="main" {...its} />
      <Line where="copies" {...its} />
      <footer><p role="alert">{problem}</p></footer>
    </section>
  );
}
