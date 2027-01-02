import { deleteWait, useTransfers } from "./transfers";
import { explain } from "./explain";
import { useEffect, useRef, useState } from "react";
import { allPrefix, type Cleanup, dayTicket, upgrade, validDays } from "@/lib/keep";
import type { Listed } from "@/lib/retention";
import type { JobView, PcView } from "@/lib/types";
import { language, tr } from "@/i18n";
import { ask } from "./ask";
import { pollAfter } from "./poll";
import { type Room, roomText, type Said, lookAtTask, spares, starter, type Admin, sumsOf } from "./cleanup-sums";
import CleanupAction from "./CleanupAction";
import type { GroupView } from "@/lib/file-pages";
import { cardFor, type Tidying } from "./files-of";
import { at, may } from "./me";
import { OURS } from "@/lib/virtual-id";
import StoreRole from "./StoreRole";
import styles from "./Retention.module.css";
import look from "./Tidy.module.css";

// Keeps the newest files of every card and deletes the rest: in the backup stores and in the copy stores, each by itself. Only what is in the list of the page counts, and at each store by itself. How many that are is known here, their names are asked for once the button is pressed.
// What is counted here is only shown. The server looks at everything anew when it is asked and once more when it is confirmed, and refuses when that is not the same.
type Where = "main" | "copies";
// What is only drawn on a real PC is unknown there.
const known = (pc: string, job: string) => pc.startsWith(OURS) || !job.startsWith(OURS);
export const idsOf = (pc: PcView, jobs: JobView[]) => jobs.filter((j) => (j.pc ?? "") === pc.id && !j.draft && known(pc.id, j.id)).map((j) => j.id);
const POLL = 700; // ms between looks at how far it is
const n = (many: number) => many.toLocaleString(language);

const COUNT = 250, AGAIN = 3000, TIMES = 5; // ms after the last change until it is counted, and how often again while a size is still being measured

type Sum = Room & { files: number; kept: number; spared: number; lost: number; stores?: number };
type Part = { pc: PcView; ids: string[]; listed?: Listed[]; preview?: Said; problem?: string }; // listed: not there when it is all that a virtual PC has

const NONE: Sum = { files: 0, kept: 0, size: 0, spared: 0, lost: 0 };
function totalOf(parts: Part[]): Sum {
  const all = parts.flatMap(({ preview, listed }) => (preview ? [{ ...sumsOf(preview, () => false), ...(!listed && { lost: 0 }) }] : []));
  const add = (one: (its: (typeof all)[number]) => number | null | undefined) => all.reduce((sum, its) => sum + (one(its) ?? 0), 0);
  return { files: add((its) => its.files), kept: add((its) => its.kept), size: all.some(({ size }) => size === null) ? null : add((its) => its.size), known: add((its) => its.size ?? its.known), spared: add((its) => its.spared), lost: add((its) => its.lost + its.synced), stores: all.some(({ stores }) => stores === undefined) ? undefined : add((its) => its.stores) };
}
// A store that several cards share counts once.
const storesIn = (groups: GroupView[]) => new Set(groups.filter(({ whole }) => !whole).map((its) => its.store ?? JSON.stringify([its.pc, its.job, its.place]))).size + groups.reduce((sum, { stores = 0 }) => sum + stores, 0);

type Props = { list: PcView[]; jobs: JobView[]; tidying?: Tidying; names: (groups: GroupView[]) => Promise<Map<GroupView, string[]>>; loaded: boolean; busy: boolean; onBusy: (busy: boolean) => void; again: () => void };
function StoreRows({ where, tidying, ...props }: Props & { where: Where }) {
  const copies = where === "copies", title = copies ? "영구 저장소" : "백업 저장소";
  // All rules see the same visible, deletable files, grouped by PC, card and place.
  const groups = tidying?.groups.filter((group) => group.copy === copies) ?? [];
  const scope = JSON.stringify([props.list.map((pc) => [pc.id, pc.online]), tidying?.mark]);
  const shared = { ...props, all: tidying?.groups ?? [], loaded: props.loaded && !!tidying, where, title, groups, scope };
  return <>{(["days", "count", "all"] as const).map((by) => (
    <div key={by}>
      <h4><StoreRole big copy={copies} /></h4>
      <Action {...shared} by={by} />
    </div>
  ))}</>;
}

type ActionProps = Omit<Props, "tidying"> & { where: Where; title: string; all: GroupView[]; groups: GroupView[]; scope: string; by: "days" | "count" | "all" };
function Action({ where, title, all: every, groups, names, scope, by, list, jobs, loaded, busy, onBusy, again }: ActionProps) {
  const days = by === "days", whole = by === "all";
  const [value, setValue] = useState(days ? "365" : "1");
  const [asked, setAsked] = useState<{ key: string; rule: Cleanup; parts: Part[]; sum: Sum; button: HTMLButtonElement; problem: string } | null>(null); // what goes, once it was asked for
  const [step, setStep] = useState<"" | "looks" | "goes">("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const keep = days ? Number(value) : Math.max(1, Number(value) || 1), lacks = !may("delete");
  const hasOld = days || whole ? groups.length > 0 : groups.some((group) => group.n > keep);
  const key = keep + ":" + scope;
  const now = useRef(key);
  useEffect(() => { now.current = key; });
  const asks = asked && (step === "goes" || asked.key === key) ? asked : null;
  const rule: Cleanup = whole ? { all: true } : days ? { days: keep } : { n: keep };
  const several = list.length > 1;
  const nameOf = (pc: PcView, text: string) => (several ? `${pc.name || "이 PC"}: ${text}` : text);

  const transfers = useTransfers();
  const waiting = groups.map((item) => (item.whole ? "" : deleteWait(cardFor(item.job), transfers))).find(Boolean);
  const blocked = !loaded ? "확인 중" : waiting || (!hasOld ? "지울 파일 없음" : "");
  // What the rule takes at each PC. counts: only the numbers, without a ticket.
  const ticket = async (counts: boolean): Promise<Part[]> => {
    if (!groups.length) return [];
    const called = await names(every);
    return Promise.all(list.flatMap((pc) => {
      const mine = groups.filter((group) => group.pc === pc.id);
      if (!mine.length) return [];
      const part = { pc, ids: idsOf(pc, jobs), listed: mine.some(({ whole }) => whole) ? undefined : mine.map((group): Listed => ({ job: group.job, place: group.place, names: called.get(group)! })) };
      return [ask<Said>(at(pc.id, "/api/disks/retention/preview"), "POST", { ...rule, ids: part.ids, where, free: true, listed: part.listed, sums: true, ...(counts && { counts }) }).then((preview): Part => {
        if (days && !((counts && preview?.token === "" || dayTicket(preview?.token, where, keep)) && spares(preview))) throw new Error(upgrade);
        if (whole && !(counts && preview?.token === "") && !preview?.token?.startsWith(allPrefix(where))) throw new Error(upgrade);
        // An older version would count what is not listed, too.
        if (!!preview?.listed !== !!part.listed || !preview.free || preview.where !== where) throw new Error("이 PC의 대시보드 버전이 낮아 정리할 수 없음");
        return { ...part, preview };
      }).catch((e: Error): Part => ({ ...part, problem: whole && e.message === "저장소 선택 필요" ? upgrade : e.message }))]; // an older version knows that rule only for all files
    }));
  };
  const problemsOf = (parts: Part[], lost: number) => [...new Set(parts.flatMap(({ pc, problem }) => (problem ? [nameOf(pc, problem)] : []))), ...(lost ? [`백업 카드 ${n(lost)}개 확인 불가`] : [])].join(", ");

  const [counted, setCounted] = useState<{ key: string; sum: Sum; problem: string }>();
  const latest = useRef(ticket);
  useEffect(() => { latest.current = ticket; });
  const fits = days ? /^\d+$/.test(value) && validDays(keep) : true;
  useEffect(() => {
    if (!loaded || !fits) return;
    let over = false, stop: (() => void) | undefined, times = 0;
    const count = async () => {
      try {
        const parts = await latest.current(true), sum = totalOf(parts);
        if (over) return;
        setCounted({ key, sum, problem: problemsOf(parts, sum.lost) });
        if (sum.size === null && ++times <= TIMES) stop = pollAfter(count, AGAIN);
      } catch (e) { if (!over) setCounted({ key, sum: NONE, problem: (e as Error).message }); }
    };
    stop = pollAfter(count, COUNT);
    return () => { over = true; stop?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all that it is about
  }, [key, loaded, fits]);

  const press = async (button: HTMLButtonElement) => {
    if (lacks || blocked) return;
    setStep("looks");
    onBusy(true);
    let parts: Part[];
    try { parts = await ticket(false); } catch (e) {
      onBusy(false);
      if (left.current) return;
      setStep("");
      return explain(button, (e as Error).message);
    }
    onBusy(false);
    if (left.current) return;
    setStep("");
    const sum = totalOf(parts), problem = problemsOf(parts, sum.lost);
    if (now.current !== key) return;
    if (sum.files && !(days && parts.some((p) => p.problem === upgrade))) setAsked({ key, rule, parts, sum, button, problem });
    else explain(button, problem || "지울 파일 없음");
  };
  const apply = async (pressed: HTMLElement, admin?: Admin) => {
    if (lacks) return;
    const { parts, button } = asks!, { start, wrong } = starter(admin);
    const why = new Set<string>();
    let begun = false;
    setStep("goes");
    onBusy(true);
    await Promise.all(parts.map(async ({ pc, ids, listed, preview }) => {
      if (!preview || !sumsOf(preview, () => false).files) return;
      try {
        let task = await start(pc.id, { ...asks!.rule, ids, where, free: true, listed, token: preview.token, confirmed: true });
        begun = true;
        for (;;) {
          for (const one of task.why) why.add(one);
          if (task.failed && !task.why.length) why.add("처리 실패");
          if (task.over) break;
          await new Promise((resolve) => setTimeout(resolve, POLL));
          task = await lookAtTask(pc.id, task);
        }
      } catch (e) { why.add(nameOf(pc, (e as Error).message)); }
    }));
    onBusy(false);
    if (wrong() && !begun) {
      if (left.current) return;
      setStep("");
      return explain(pressed, wrong(), 4000, undefined, true);
    }
    again();
    if (left.current) return;
    setAsked(null);
    setStep("");
    if (why.size) explain(button, [...why].join(", "));
  };
  const change = (next: string) => { setAsked(null); setValue(next); };
  const sentence = whole ? tr("모두 삭제") : days
    ? (keep === 1 ? tr("최근 1일 이내 파일만 남기고 모두 삭제").replace("1", "{0}") : tr("최근{0}일 이내 파일만 남기고 모두 삭제"))
    : (keep === 1 ? tr("최근 파일 1개만 남기고 삭제").replace("1", "{0}") : tr("최근 파일{0}개만 남기고 삭제"));
  const close = () => { if (step !== "goes") setAsked(null); };
  const sum = fits ? counted?.sum : undefined, many = (count: number) => tr("{0}개").replace("{0}", n(count));
  return <>
    <CleanupAction waiting={waiting} rule={whole ? "all" : days ? "days" : "store"} sentence={sentence} name={days ? `${title} 보관할 일수` : `${title} 보관할 개수`} value={value}
      busy={busy} step={step} blocked={blocked} problem={asks?.problem} sum={asks?.sum} kept={asks?.sum.kept}
      change={change} press={press} apply={apply} close={close} />
    <div className={`${look.counts} ${styles.counts}`} data-old={counted?.key !== key || undefined}>
      {sum && <>
        <span>저장소 <b>{many(storesIn(groups))}</b></span>
        <span>전체 <b>{many(sum.files + sum.kept)}</b></span>
        <span>삭제 <b>{many(sum.files)}</b></span>
        <span>남음 <b>{many(sum.kept)}</b></span>
        <span data-room={sum.files && (sum.size ?? 1) ? "some" : "none"}>확보 <b>{roomText(sum)}</b></span>
        {counted!.problem && <p>{counted!.problem}</p>}
      </>}
    </div>
  </>;
}

export default function Retention(props: Omit<Props, "busy" | "onBusy">) {
  const [busy, setBusy] = useState(false);
  const its = { ...props, busy, onBusy: setBusy };
  return (
    <section className={`${look.pane} ${styles.pane}`} aria-label="파일 관리">
      <div className={styles.rows}>
        <StoreRows where="main" {...its} />
        <StoreRows where="copies" {...its} />
      </div>
    </section>
  );
}
