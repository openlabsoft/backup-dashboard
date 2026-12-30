import { useState } from "react";
import type { TaskView } from "@/lib/disks";
import type { Preview } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Files.module.css";
import { time } from "./format";
import { at, may } from "./me";
import Popup from "./Popup";
import { OURS } from "./pretend-state";

type Review = { pc: PcView; ids: string[]; preview?: Preview; error?: string; task?: TaskView };
const count = (r: Review) => r.preview?.cards.reduce((sum, card) => sum + card.remove.length, 0) ?? 0;
const label = (pc: PcView) => pc.name || "이 PC";

export default function Retention({ list, jobs, again }: { list: PcView[]; jobs: JobView[]; again: () => void }) {
  const [value, setValue] = useState("1"), [reviews, setReviews] = useState<Review[]>([]);
  const [busy, setBusy] = useState(false), [confirm, setConfirm] = useState(false), [used, setUsed] = useState(false);
  const n = Number(value), valid = /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(n);
  const total = reviews.reduce((sum, r) => sum + count(r), 0);
  const blocked = !may("delete") ? "삭제 권한 필요" : [...list, ...jobs].some((one) => one.id.startsWith(OURS)) ? "가상 PC나 가상 백업이 포함되어 정리 불가" : "";
  const inspect = async () => {
    setBusy(true);
    setUsed(false);
    setReviews([]);
    const next = await Promise.all(list.map(async (pc): Promise<Review> => {
      const ids = jobs.filter((j) => (j.pc ?? "") === pc.id && !j.draft).map((j) => j.id);
      if (!pc.online) return { pc, ids, error: "연결 안 됨" };
      try {
        const preview = await ask<Preview>(at(pc.id, "/api/disks/retention/preview"), "POST", { ids, n });
        if (!preview?.token || !Array.isArray(preview.cards)) throw new Error("처리 실패");
        return { pc, ids, preview };
      } catch (e) { return { pc, ids, error: (e as Error).message }; }
    }));
    setReviews(next);
    setBusy(false);
  };
  const apply = async () => {
    setConfirm(false);
    if (blocked || busy || used || !valid || !total) return;
    setBusy(true);
    setUsed(true);
    await Promise.all(reviews.map(async (r) => {
      if (!count(r)) return;
      const report = (result: Partial<Review>) => setReviews((all) => all.map((one) => one.pc.id === r.pc.id ? { ...one, ...result } : one));
      try {
        let task = await ask<TaskView>(at(r.pc.id, "/api/disks/retention/apply"), "POST", { ids: r.ids, n, token: r.preview!.token, confirmed: true });
        while (!task.over) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          task = await ask<TaskView>(at(r.pc.id, "/api/disks/task/" + task.id));
        }
        report({ task });
      } catch (e) { report({ error: (e as Error).message }); }
    }));
    again();
    setBusy(false);
  };
  return (
    <section className={styles.manage} aria-label="파일 관리">
      <h3>파일 관리</h3>
      <p>선택한 PC의 카드마다 최신 파일을 남깁니다. 검색·저장 위치·기간과 관계없이 모든 백업 위치에 적용합니다. 복사 저장소와 위치별 마지막 성공 백업은 보존합니다.</p>
      {blocked ? <p role="alert">{blocked}</p> : <>
        <div>
          <label>카드마다 최신 <input type="text" inputMode="numeric" aria-label="보관할 파일 수" aria-invalid={!valid} value={value} disabled={busy} onChange={(e) => { setReviews([]); setValue(e.target.value); }} />개 보관</label>
          <button type="button" disabled={busy || !valid || !list.length} onClick={inspect}>미리보기</button>
          {!valid && <span role="alert">1 이상의 정수 입력 필요</span>}
          {busy && <span role="status">{used ? "삭제 중" : "확인 중"}</span>}
        </div>
        {reviews.map(({ pc, preview, error, task }) => (
          <article key={pc.id}>
            <b>{label(pc)}</b>{pc.id && <small> · {pc.id}</small>}
            {error && <p role="alert">{error}</p>}
            {task && <p role="status">{`삭제 완료 ${task.rows.filter((r) => r.state === "gone").length}개`}</p>}
            {task?.rows.filter((r) => r.state === "failed").map((r) => <p role="alert" key={JSON.stringify([r.job, r.name])}>{preview?.cards.find((c) => c.id === r.job)?.name} · {r.name} · {r.why}</p>)}
            {!used && !error && !preview?.cards.length && <p>백업 파일 없음</p>}
            {!used && preview?.cards.map((card) => <details key={card.id} open={!!card.remove.length}>
              <summary>{card.name} · {card.reason ?? `보관 ${card.keep.length}개 · 삭제 대상 ${card.remove.length}개`}</summary>
              <small>{card.id}</small>
              {[...card.keep, ...card.remove].map((f) => <p key={f.name} data-remove={card.remove.includes(f) || undefined}>{card.remove.includes(f) ? "삭제 대상" : "보관"} · {time(f.at)} · {f.name}</p>)}
            </details>)}
          </article>
        ))}
        {!!reviews.length && !used && <button type="button" disabled={!total || busy} onClick={() => setConfirm(true)}>{`삭제 대상 ${total}개 확인`}</button>}
        {confirm && <Popup kept title="백업 파일 삭제 확인" sign="remove" danger onClose={() => setConfirm(false)}>
          <div className={styles.confirm}>
            {reviews.filter(count).map((r) => <p key={r.pc.id}>{label(r.pc)} · {`${count(r)}개`}</p>)}
            <b>{`미리 본 파일 ${total}개를 영구 삭제합니다. 되돌릴 수 없습니다.`}</b>
            <footer><button type="button" onClick={() => setConfirm(false)}>취소</button><button type="button" onClick={apply}>영구 삭제</button></footer>
          </div>
        </Popup>}
      </>}
    </section>
  );
}
