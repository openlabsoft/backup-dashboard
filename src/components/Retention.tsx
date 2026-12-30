import { useState } from "react";
import type { Row, TaskView } from "@/lib/disks";
import type { Preview } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { language } from "@/i18n";
import { ask } from "./ask";
import Arrow from "./Arrow";
import base from "./Backups.module.css";
import Fold from "./Fold";
import { time } from "./format";
import Icon, { Sign } from "./Icon";
import { at, may } from "./me";
import Popup from "./Popup";
import { OURS } from "./pretend-state";
import styles from "./Retention.module.css";
import Steady from "./Steady";

// Keeps the newest files of every card and deletes the rest: of the places of the backups and of the copy stores, each by itself.
type Where = "main" | "copies";
type Card = Preview["cards"][number];
// What is only drawn on a real PC is unknown there.
export const idsOf = (pc: PcView, jobs: JobView[]) => jobs.filter((j) => (j.pc ?? "") === pc.id && !j.draft && (pc.id.startsWith(OURS) || !j.id.startsWith(OURS))).map((j) => j.id);
type Review = { pc: PcView; ids: string[]; preview?: Preview; error?: string; task?: TaskView };
const NONE = "\u00a0", MOST = 999;
const count = (r: Review) => r.preview?.cards.reduce((sum, card) => sum + card.remove.length, 0) ?? 0;
const label = (pc: PcView) => pc.name || "이 PC";
const n = (many: number) => many.toLocaleString(language);
const keyOf = (pc: PcView, card: Card) => JSON.stringify([pc.id, card.id, card.store]);

// History validates the typed text on submission. File retention still normalizes to 1..999 on blur.
export function Count({ value, name, disabled, onChange, validateOnSubmit = false, error }: {
  value: string; name: string; disabled: boolean; onChange: (value: string) => void; validateOnSubmit?: boolean; error?: string;
}) {
  const max = validateOnSubmit ? Number.MAX_SAFE_INTEGER : MOST;
  const now = Number(value) || 0, to = (next: number) => onChange(String(Math.max(1, Math.min(max, next))));
  return (
    <span className={styles.count} data-off={disabled || undefined}>
      <button type="button" aria-label="하나 적게" disabled={disabled || now <= 1} onClick={() => to(now - 1)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg></button>
      <input type="text" inputMode="numeric" maxLength={validateOnSubmit ? undefined : 3} aria-label={name} aria-invalid={error ? true : undefined} aria-describedby={error} value={value} disabled={disabled} onFocus={(e) => e.target.select()} onChange={(e) => onChange(validateOnSubmit ? e.target.value : e.target.value.replace(/\D/g, ""))} onBlur={validateOnSubmit ? undefined : () => to(now)}
        onKeyDown={(e) => { const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0; if (step) { e.preventDefault(); to(now + step); } }} />
      <button type="button" aria-label="하나 많게" disabled={disabled || now >= max} onClick={() => to(now + 1)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
    </span>
  );
}

function CardLine({ card, job, pc, rows, open, onTurn }: { card: Card; job?: JobView; pc?: string; rows?: Row[]; open: boolean; onTurn: () => void }) {
  const files = [...card.keep.map((f) => ({ ...f, goes: false })), ...card.remove.map((f) => ({ ...f, goes: true }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const rowOf = (f: (typeof files)[number]) => rows?.find((r) => r.job === card.id && r.name === f.name && r.place === f.place);
  const bad = card.remove.map((f) => rowOf({ ...f, goes: true })).find((r) => r?.state === "failed");
  return (
    <li data-kind={job?.type}>
      <header>
        <i>{job && <Icon type={job.type} />}</i>
        <div><b title={card.name}>{card.name}</b>{(card.store || pc) && <small>{[card.store, pc].filter(Boolean).join(" · ")}</small>}</div>
        {card.reason ? <em title={card.reason}>{card.reason}</em> : <p><span>{`보관 ${n(card.keep.length)}`}</span><span data-goes={card.remove.length > 0 || undefined}>{`삭제 ${n(card.remove.length)}`}</span></p>}
        {files.length > 0 ? <Arrow open={open} name={card.name} onTurn={onTurn} /> : <s />}
      </header>
      {bad && <p role="alert">{bad.why}</p>}
      <Fold open={open} lazy><ol>{files.map((f) => { const state = rowOf(f)?.state; return <li key={`${f.place} ${f.name}`} data-goes={f.goes || undefined}><em>{!f.goes ? "보관" : state === "gone" ? "삭제됨" : state === "failed" ? "실패" : "삭제"}</em><span>{time(f.at)}</span><b title={f.name}>{f.name}</b></li>; })}</ol></Fold>
    </li>
  );
}

function Side({ where, list, jobs, again }: { where: Where; list: PcView[]; jobs: JobView[]; again: () => void }) {
  const [value, setValue] = useState("1"), [reviews, setReviews] = useState<Review[]>([]);
  const [busy, setBusy] = useState(false), [confirm, setConfirm] = useState(false), [used, setUsed] = useState(false);
  const [open, setOpen] = useState<string[]>([]);
  const copies = where === "copies", title = copies ? "복사 저장소" : "백업 저장소";
  const keep = Number(value), valid = Number.isSafeInteger(keep) && keep >= 1 && keep <= MOST;
  const total = used ? 0 : reviews.reduce((sum, r) => sum + count(r), 0);
  const lacks = may("delete") ? "" : "삭제 권한 없음";
  const inspect = async () => {
    setBusy(true);
    setUsed(false);
    setReviews([]);
    setOpen([]);
    const next = await Promise.all(list.map(async (pc): Promise<Review> => {
      const ids = idsOf(pc, jobs);
      if (!pc.online) return { pc, ids, error: "연결 끊김" };
      try {
        const preview = await ask<Preview>(at(pc.id, "/api/disks/retention/preview"), "POST", { ids, n: keep, where });
        if (!preview?.token || !Array.isArray(preview.cards)) throw new Error("처리 실패");
        // An older version knows only the places of the backups, and would delete there.
        if (copies && preview.where !== where) throw new Error("이 PC의 대시보드 버전이 낮아 정리할 수 없음");
        return { pc, ids, preview };
      } catch (e) { return { pc, ids, error: (e as Error).message }; }
    }));
    setReviews(next);
    setBusy(false);
  };
  const apply = async () => {
    setConfirm(false);
    if (lacks || busy || used || !valid || !total) return;
    setBusy(true);
    setUsed(true);
    await Promise.all(reviews.map(async (r) => {
      if (!count(r)) return;
      const report = (result: Partial<Review>) => setReviews((all) => all.map((one) => one.pc.id === r.pc.id ? { ...one, ...result } : one));
      try {
        let task = await ask<TaskView>(at(r.pc.id, "/api/disks/retention/apply"), "POST", { ids: r.ids, n: keep, where, token: r.preview!.token, confirmed: true });
        while (!task.over) {
          report({ task });
          await new Promise((resolve) => setTimeout(resolve, 700));
          task = await ask<TaskView>(at(r.pc.id, "/api/disks/task/" + task.id));
        }
        report({ task });
      } catch (e) { report({ error: (e as Error).message }); }
    }));
    again();
    setBusy(false);
  };
  const rows = reviews.flatMap((r) => r.task?.rows ?? []), gone = rows.filter((r) => r.state === "gone").length, failed = rows.filter((r) => r.state === "failed").length;
  const cards = reviews.flatMap((r) => (r.preview?.cards ?? []).map((card) => ({ pc: r.pc, card, rows: r.task?.rows })));
  const errors = reviews.filter((r) => r.error);
  const said = lacks || (!valid ? "1 이상의 수 필요" : busy ? (used ? `삭제 중 ${n(gone)}개` : "확인 중") : used ? [`${n(gone)}개 삭제 완료`, failed && `${n(failed)}개 실패`].filter(Boolean).join(" · ") : !reviews.length ? "" : total ? `삭제 대상 ${n(total)}개` : cards.length ? "삭제 대상 없음" : errors.length ? "" : "백업 파일 없음");
  return (
    <article className={styles.side} aria-label={title}>
      <h4><Sign of={copies ? "copy" : "disk"} />{title}</h4>
      <div className={styles.set}>
        <p>카드마다 최신<Count value={value} name={`${title} 보관 개수`} disabled={busy || !!lacks} onChange={(next) => { setReviews([]); setUsed(false); setValue(next); }} />개만 보관</p>
        <p className={styles.said} role="status" data-bad={!!lacks || !valid || (used && failed > 0) || undefined}>{said || NONE}</p>
        <button type="button" disabled={busy || !valid || !list.length || !!lacks} onClick={inspect}>미리보기</button>
        <button type="button" className={styles.drop} disabled={!total || busy} onClick={() => setConfirm(true)}><Sign of="remove" /><Steady of={["나머지 모두 삭제", "삭제 중"]} now={busy && used ? "삭제 중" : "나머지 모두 삭제"} /></button>
      </div>
      {errors.map((r) => <p key={r.pc.id} className={styles.wrong} role="alert">{list.length > 1 ? `${label(r.pc)}: ${r.error}` : r.error}</p>)}
      <Fold open={cards.length > 0} lazy>
        <ul className={styles.cards}>{cards.map(({ pc, card, rows }) => {
          const key = keyOf(pc, card);
          return <CardLine key={key} card={card} rows={rows} pc={list.length > 1 ? label(pc) : undefined} job={jobs.find((j) => j.id === card.id && (j.pc ?? "") === pc.id)} open={open.includes(key)} onTurn={() => setOpen((all) => (all.includes(key) ? all.filter((one) => one !== key) : [...all, key]))} />;
        })}</ul>
      </Fold>
      {confirm && <Popup kept title={`${title} 백업 파일 삭제 확인`} sign="remove" danger onClose={() => setConfirm(false)}>
        <div className={styles.confirm}>
          <b>{`백업 파일 ${n(total)}개 영구 삭제. 되돌릴 수 없음`}</b>
          <ul>{reviews.filter(count).map((r) => <li key={r.pc.id}><Sign of="pc" /><span>{label(r.pc)}</span><b>{`${n(count(r))}개`}</b></li>)}</ul>
          <footer><button type="button" onClick={() => setConfirm(false)}>취소</button><button type="button" className={base.danger} onClick={apply}>영구 삭제</button></footer>
        </div>
      </Popup>}
    </article>
  );
}

export default function Retention(props: { list: PcView[]; jobs: JobView[]; again: () => void }) {
  return (
    <section className={styles.manage} aria-label="파일 관리">
      <Side where="main" {...props} />
      <Side where="copies" {...props} />
    </section>
  );
}
