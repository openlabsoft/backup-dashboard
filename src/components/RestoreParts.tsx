import { language, tr } from "@/i18n";
import { BEFORE, type RestorePut, type RestoreResult, type RestoreStep } from "@/lib/restore-types";
import type { JobView } from "@/lib/types";
import form from "./Backups.module.css";
import Bubble from "./Bubble";
import { timestamp } from "./format";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Popup from "./Popup";
import { type RefObject, useState } from "react";
import own from "./RestoreTab.module.css";

export const NONE = "\u00a0";
export const WORD: Record<RestoreResult, string> = { ok: "성공", failed: "실패", stopped: "중단" };
const MARKS = { ok: "M5 12.5l4.5 4.5L19 7.5", failed: "M12 6v7M12 17.4v.2", stopped: "M9 7v10M15 7v10" };
export const Mark = ({ of }: { of: RestoreResult }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={MARKS[of]} /></svg>;
export const count = (many: number) => many.toLocaleString(language);

// The three parts of a restore, and the steps of the program that each of them is made of.
export const DOES: Record<RestoreStep["id"], string> = { find: "백업 찾기", dock: "도커 준비", fetch: "내려받기", test: "압축 풀고 검사", load: "도커에 넣기", boot: "프로그램 켜기", look: "내용 확인", make: "복원할 폴더 만들기", save: "현재 데이터 백업", tried: "복원 테스트", put: "복원" };
// Up to version 1282 the test was unpacked beside the original too, and nothing was unpacked after it.
const TRY: RestoreStep["id"][] = ["dock", "find", "fetch", "test", "load", "boot", "look", "make"];
export type PartNow = { name: string; its: RestoreStep[]; bad?: RestoreResult; skipped: boolean; ms: number };
export const partsNow = (steps: RestoreStep[]): PartNow[] => {
  const apart = steps.some(({ id }) => id === "tried"), all: [string, RestoreStep["id"][]][] = [["현재 데이터 백업", ["save"]], ["복원 테스트", apart ? ["tried"] : TRY], ["복원", apart ? [...TRY, "put"] : ["put"]]];
  return all.map(([name, ids]) => {
    const its = steps.filter((s) => ids.includes(s.id));
    return { name, its, bad: its.find((s) => s.result === "failed" || s.result === "stopped")?.result as RestoreResult | undefined, skipped: its.length > 0 && its.every((s) => s.result === "none"), ms: its.reduce((n, s) => n + s.ms, 0) };
  });
};

// The parts as tabs. Choosing one only shows what is in it. here: the one that runs; says: a word beside each.
export function Parts({ parts, here, picked, says, panel, onPick }: { parts: PartNow[]; here: number; picked: number; says: string[]; panel: string; onPick: (i: number) => void }) {
  const keys = (e: React.KeyboardEvent<HTMLElement>) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = (picked + by + parts.length) % parts.length;
    onPick(next);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div className={own.parts} role="tablist" aria-label="복원 단계" onKeyDown={keys}>{parts.map(({ name, its, bad, skipped }, i) => (
      <button key={name} type="button" role="tab" id={`${panel}-${i}`} aria-selected={picked === i} aria-controls={panel} tabIndex={picked === i ? 0 : -1} data-l={here === i ? "here" : skipped ? "none" : its.length ? "done" : undefined} data-r={bad} onClick={() => onPick(i)}>
        <span className={own.node}>{here !== i && its.length > 0 && !skipped ? <Mark of={bad ?? "ok"} /> : <i>{i + 1}</i>}</span>
        <b>{name}</b>
        {says[i] && <small>{says[i]}</small>}
      </button>
    ))}</div>
  );
}

// The last question: what goes where. Nothing was changed until here. The name of an old folder ends with the time, which is only known later. Without a backup of what is there now, it is the way back to that one that is offered first.
// to: into this new folder instead, and then nothing that is there now is touched.
// at: the button that was pressed. It asks in a bubble there, and on a narrow page in a popup.
type Asked = { at: RefObject<HTMLElement | null>; job: JobView; file: string; to?: string; puts: RestorePut[]; there: boolean; saved?: string; when?: string; unsure: boolean };
export function Confirm({ at: frame, job, file, to, puts, there, saved, when, unsure, onClose, onBack, onYes }: Asked & { onClose: () => void; onBack: () => void; onYes: (saved: boolean) => void }) {
  const skip = job.type === "folder" ? job.skip ?? [] : [], bare = !to && there && !saved; // when: what changed since then is only in the folder that gets another name
  const [narrow] = useState(() => matchMedia("(max-width: 700px)").matches);
  const asks = (
      <div className={own.ask}>
        <dl>
          <div><dt>백업 카드</dt><dd data-keep>{nameOf(job)}</dd></div>
          <div><dt>백업 파일</dt><dd data-keep>{file}</dd></div>
          {to && <div className={own.change}><dt>복원할 폴더</dt><dd><span data-keep>{to}</span><span>새로 만듦</span></dd><dt>원본 폴더</dt><dd>그대로 둠</dd></div>}
          {!to && puts.map(({ at, old }) => <div key={at} className={own.change} data-swap={there || undefined}>
            <dt>복원 위치</dt><dd data-keep>{at}</dd>
            <dt>지금 있는 폴더</dt><dd>{there ? <><span>이름을 바꿔 남김</span><span data-keep>{old ?? `${at}${BEFORE}${tr("날짜-시각")}`}</span></> : "없음"}</dd>
          </div>)}
          {!to && !bare && <div><dt>현재 데이터 백업</dt><dd>{saved ? <><span>{when ? timestamp(when) : "완료"}</span><span data-keep>{saved}</span></> : "지금 폴더가 없어 건너뜀"}</dd></div>}
          {!to && unsure && <div><dt>복원 테스트</dt><dd><span>압축만 풀고 검사</span><span>프로그램이 켜지는지는 확인 안 함</span></dd></div>}
          {!to && job.service && <div><dt>잠시 끄는 서비스</dt><dd data-keep>{job.service}</dd></div>}
          {skip.length > 0 && <div data-warn><dt>백업에 없는 폴더</dt><dd><span>{to ? "복원한 폴더에는 없음" : "복원한 폴더에는 없고, 이름을 바꾼 폴더에만 남음"}</span><span data-keep>{skip.join(", ")}</span></dd></div>}
        </dl>
        {!to && !job.service && there && <p>{job.type === "svn" ? "SVN 서버가 켜져 있으면 먼저 끄기" : "이 폴더를 쓰는 프로그램은 먼저 닫기"}</p>}
        {bare && <div className={own.bare} role="alert"><Mark of="failed" /><strong>복원 전 백업을 안 했음</strong><span>지금 데이터는 이름을 바꾼 폴더에만 남음</span></div>}
        <div className={own.answers}><button type="button" onClick={onClose}>취소</button>{bare
          ? <><button type="button" onClick={() => onYes(false)}>백업 없이 복원</button><button type="button" className={own.yes} onClick={onBack} autoFocus>백업하러 가기</button></>
          : <button type="button" className={own.yes} onClick={() => onYes(true)}><Sign of="bring" />복원</button>}</div>
      </div>
  );
  return narrow ? <Popup title="복원" sign="bring" onClose={onClose}>{asks}</Popup>
    : <Bubble frame={frame} at="" end confirm={tr("복원")} onClose={onClose}><section className={`${form.form} ${own.says}`}><h3><Sign of="bring" />복원</h3>{asks}</section></Bubble>;
}