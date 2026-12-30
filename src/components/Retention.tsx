import { buttonState } from "./explain";
import { useEffect, useRef, useState } from "react";
import type { TaskView } from "@/lib/disks";
import type { Listed, Preview } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { language } from "@/i18n";
import { ask } from "./ask";
import base from "./Backups.module.css";
import shell from "./Eggs.module.css";
import type { Spot } from "./files-of";
import { bytes } from "./format";
import { Sign } from "./Icon";
import { at, may } from "./me";
import { OURS } from "./pretend-state";
import styles from "./Retention.module.css";
import Steady from "./Steady";
import look from "./Tidy.module.css";

// Keeps the newest files of every card and deletes the rest: in the backup stores and in the copy stores, each by itself. Only what is in the list of the page counts, and at each store by itself.
// What is counted here is only shown. The server looks at everything anew when it is asked and once more when it is confirmed, and refuses when that is not the same.
type Where = "main" | "copies";
// What is only drawn on a real PC is unknown there.
const known = (pc: string, job: string) => pc.startsWith(OURS) || !job.startsWith(OURS);
export const idsOf = (pc: PcView, jobs: JobView[]) => jobs.filter((j) => (j.pc ?? "") === pc.id && !j.draft && known(pc.id, j.id)).map((j) => j.id);
const NONE = "\u00a0", MOST = 999, POLL = 700; // ms between looks at how far it is
const n = (many: number) => many.toLocaleString(language);

// History validates the typed text on submission. File retention still normalizes to 1..999 on blur.
export function Count({ value, name, disabled, onChange, validateOnSubmit = false, limit, error }: {
  value: string; name: string; disabled: boolean; onChange: (value: string) => void; validateOnSubmit?: boolean; limit?: number; error?: string;
}) {
  const max = limit ?? (validateOnSubmit ? Number.MAX_SAFE_INTEGER : MOST);
  const now = Number(value) || 0, to = (next: number) => onChange(String(Math.max(1, Math.min(max, next))));
  return (
    <span className={styles.count}>
      <button type="button" aria-label="하나 적게" className={disabled || now === 1 ? shell.unavailable : undefined} {...buttonState(disabled ? "진행 중" : now === 1 && "1 이상의 정수", disabled ? "busy" : "unavailable")} onClick={() => to(now - 1)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg></button>
      <input type="text" inputMode="numeric" maxLength={validateOnSubmit ? undefined : 3} aria-label={name} aria-invalid={error ? true : undefined} aria-describedby={error} value={value} disabled={disabled} onFocus={(e) => e.target.select()} onChange={(e) => onChange(validateOnSubmit ? e.target.value : e.target.value.replace(/\D/g, ""))} onBlur={validateOnSubmit ? undefined : () => to(now)}
        onKeyDown={(e) => { const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0; if (step) { e.preventDefault(); to(now + step); } }} />
      <button type="button" aria-label="하나 많게" className={disabled || now === max ? shell.unavailable : undefined} {...buttonState(disabled ? "진행 중" : now === max && `최대 ${max}개`, disabled ? "busy" : "unavailable")} onClick={() => to(now + 1)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
    </span>
  );
}

export type OneListed = { job: string; spot: Spot };
type Sum = { files: number; size: number | null };
type Part = { pc: PcView; ids: string[]; listed: Listed[]; preview?: Preview; problem?: string };
const sizeOf = (files: { bytes?: number | null }[]): Sum => ({ files: files.length, size: files.some((f) => typeof f.bytes !== "number") ? null : files.reduce((sum, f) => sum + f.bytes!, 0) });

type Props = { list: PcView[]; jobs: JobView[]; listed: OneListed[]; loaded: boolean; busy: boolean; onBusy: (busy: boolean) => void; onProblem: (text: string) => void; again: () => void };
function Line({ where, list, jobs, listed, loaded, busy, onBusy, onProblem, again }: Props & { where: Where }) {
  const [value, setValue] = useState("1");
  const [asked, setAsked] = useState<{ key: string; parts: Part[]; sum: Sum } | null>(null); // what goes, once it was asked for
  const [step, setStep] = useState<"" | "looks" | "goes">("");
  const [told, setTold] = useState({ key: "", text: "" });
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const keep = Math.max(1, Number(value) || 1), lacks = !may("delete");
  // One that cannot be deleted is not counted either.
  const its = listed.filter(({ job, spot }) => spot.copy === (where === "copies") && !spot.file.no && known(spot.pc, job));
  const groups = [...Map.groupBy(its, ({ job, spot }) => JSON.stringify([spot.pc, job, spot.id])).values()];
  const old = groups.flatMap((group) => group.map(({ spot }) => spot.file).sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1)).slice(keep));
  // Another choice above, or another number, is asked anew.
  const key = JSON.stringify([keep, list.map((pc) => [pc.id, pc.online]), groups.map((group) => [group[0].job, group[0].spot.id, group.length, group.map(({ spot }) => spot.file.name)])]);
  const now = useRef(key);
  useEffect(() => { now.current = key; });
  const asks = asked && (step === "goes" || asked.key === key) ? asked : null, said = told.key === key || step === "goes" ? told.text : "";
  const sum = asks?.sum ?? sizeOf(old), several = list.length > 1;
  const nameOf = (pc: PcView, text: string) => (several ? `${pc.name || "이 PC"}: ${text}` : text);

  const blocked = lacks ? "삭제 권한 없음" : !loaded ? "확인 중" : !old.length ? "지울 파일 없음" : "";
  const press = async () => {
    if (blocked) return;
    setStep("looks");
    setTold({ key: "", text: "" });
    onProblem("");
    onBusy(true);
    const parts = await Promise.all(list.flatMap((pc) => {
      const mine = groups.filter((group) => group[0].spot.pc === pc.id);
      if (!mine.length) return [];
      const part = { pc, ids: idsOf(pc, jobs), listed: mine.map((group): Listed => ({ job: group[0].job, place: group[0].spot.id, names: group.map(({ spot }) => spot.file.name) })) };
      return [ask<Preview>(at(pc.id, "/api/disks/retention/preview"), "POST", { n: keep, ids: part.ids, where, free: true, listed: part.listed }).then((preview): Part => {
        // An older version would count what is not listed, too.
        if (!preview?.listed || !preview.free || preview.where !== where) throw new Error("이 PC의 대시보드 버전이 낮아 정리할 수 없음");
        return { ...part, preview };
      }).catch((e: Error): Part => ({ ...part, problem: e.message }))];
    }));
    onBusy(false);
    if (left.current) return;
    setStep("");
    const cards = parts.flatMap(({ preview }) => preview?.cards ?? []), lost = cards.filter((card) => card.reason).length, sum = sizeOf(cards.flatMap((card) => card.remove));
    onProblem([...new Set(parts.flatMap(({ pc, problem }) => (problem ? [nameOf(pc, problem)] : []))), ...(lost ? [`백업 카드 ${n(lost)}개 확인 불가`] : [])].join(", "));
    if (now.current !== key) return;
    if (sum.files) setAsked({ key, parts, sum }); else setTold({ key, text: "지울 파일 없음" });
  };
  const apply = async () => {
    if (lacks) return;
    const { parts } = asks!;
    let gone = 0, failed = 0;
    const why = new Set<string>();
    setStep("goes");
    onBusy(true);
    await Promise.all(parts.map(async ({ pc, ids, listed, preview }) => {
      const wanted = preview?.cards.reduce((sum, card) => sum + card.remove.length, 0);
      if (!wanted) return;
      let done = 0, bad = 0;
      try {
        let task = await ask<TaskView>(at(pc.id, "/api/disks/retention/apply"), "POST", { n: keep, ids, where, free: true, listed, token: preview!.token, confirmed: true });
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
  const change = (next: string) => { onProblem(""); setTold({ key: "", text: "" }); setValue(next); };
  const done = told.key === DONE && !asks ? told.text : "", copies = where === "copies", title = copies ? "복사 저장소" : "백업 저장소";
  const count = <Count value={value} name={`${title} 보관할 개수`} disabled={busy || !!step} onChange={change} />;
  return (
    <div>
      <h4><Sign of={copies ? "copy" : "disk"} />{title}</h4>
      <p className={look.what}>카드마다 최신{count}개만 남기기</p>
      <p className={look.sum} role="status">{done || said ? <b>{done || said}</b> : loaded ? <><b>{`${n(sum.files)}개`}</b>{sum.size !== null && `\u2002${bytes(sum.size)}`}</> : NONE}</p>
      <div className={look.acts}>{asks ? <>
        <button type="button" className={step === "goes" ? shell.unavailable : undefined} {...buttonState(step === "goes" && "진행 중", "busy")} onClick={() => setAsked(null)}>취소</button>
        <button type="button" className={busy || step === "goes" || lacks ? shell.unavailable : base.primary} {...buttonState(step === "goes" || busy ? "진행 중" : lacks && "삭제 권한 없음", busy || step === "goes" ? "busy" : "unavailable")} onClick={() => void apply()}><Steady of={["확인", "삭제 중"]} now={step === "goes" ? "삭제 중" : "확인"} /></button>
      </> : <button type="button" className={busy || step || blocked ? `${look.drop} ${shell.unavailable}` : look.drop} {...buttonState(busy || !!step ? "진행 중" : blocked, busy || !!step || (!lacks && !loaded) ? "busy" : "unavailable")} onClick={() => void press()}>삭제</button>}</div>
    </div>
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
