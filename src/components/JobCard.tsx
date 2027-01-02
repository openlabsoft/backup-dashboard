import Band from "./Band";
import band from "./Band.module.css";
import { Component, createRef, memo, type ReactNode, Suspense, useCallback, useRef } from "react";
import { how, still } from "./slide";
import { block, buttonState } from "./explain";
import { useFold } from "./folds";
import type { JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import Arrow from "./Arrow";
import { Heading, Info, Switch } from "./Card";
import { type Checked, Checkup, Faults, Todo } from "./Checkup";
import { useDragged } from "./Dragged";
import drop from "./Dragged.module.css";
import { headOf, useHead } from "./heads";
import { Together } from "./EggMenu";
import { useMarks } from "./marks";
import { linesOf } from "./lines-of";
import Eggs from "./Eggs";
import Fold from "./Fold";
import { Sign } from "./Icon";
import { Ends } from "./Keys";
import { nameOf } from "./kinds";
import Log from "./Log";
import { useLying } from "./Lying";
import { may } from "./me";
import ChainLost from "./ChainLost";
import Odd from "./Odd";
import Returned from "./Returned";
import Progress, { Brief, News } from "./Progress";
import Remove from "./Remove";
import { useShow } from "./show";
import { Garden, useGardener } from "./gardener";
import Steady from "./Steady";
import { trouble } from "./trouble";
import Where, { type Place } from "./Where";

export type Telling = "process" | "log" | "restore"; // the popups that a card opens

type Props = {
  job: JobView;
  pc: string;
  online?: boolean; // whether that PC can be reached, when there are several // the name of the PC it is on
  checked?: Checked; // what the test of its settings found
  hint?: string;
  form: React.ReactNode; // the open settings
  open: boolean; // they are, and not on their way out
  short: boolean; // only one line
  added: boolean;
  popping: boolean;
  leaving: boolean;
  hidden: boolean; // not looked for just now: it stays in the page, so that open settings keep what was typed
  onAct: (method: string, what: string, body?: unknown) => void; // asks the server for something about this backup
  onChecked: (checked: Record<string, Checked>) => void;
  onSettings: () => void;
  onFold: () => void;
  onPlace: (which: Place, at: string) => void;
  onTell: (what: Telling) => void;
  onRemove: () => void;
};

type HeadProps = { id: string; short: boolean; children: ReactNode };

// Measure before React replaces the controls and reflows the PC line. Coordinates
// are relative to this card so moving another card never moves the title twice.
function measure(head: HTMLDivElement) {
  const box = head.getBoundingClientRect();
  const parts = new Map<HTMLElement, DOMRect>();
  for (const el of head.querySelectorAll<HTMLElement>(
    `.${styles.soft} > span:first-child, [role="button"]:has(> [data-keep]), [data-keep], [data-open-pc], .${styles.icon}, h2, :scope > :not(.${styles.name})`
  )) {
    const rect = el.getBoundingClientRect();
    if (rect.width && rect.height) parts.set(el, new DOMRect(rect.left - box.left, rect.top - box.top, rect.width, rect.height));
  }
  return { height: box.height, parts };
}

type Start = ReturnType<typeof measure> | null;

class CardHead extends Component<HeadProps, object, Start> {
  private head = createRef<HTMLDivElement>();
  private motion: Animation[] = [];

  getSnapshotBeforeUpdate(prev: HeadProps): Start {
    if (prev.short === this.props.short) return null;
    const head = this.head.current!;
    const box = head.getBoundingClientRect();
    const before = !still() && box.bottom > 0 && box.top < innerHeight ? measure(head) : null;
    for (const animation of this.motion) animation.cancel();
    this.motion = [];
    return before;
  }

  componentDidUpdate(_prev: HeadProps, _state: object, before: Start) {
    if (!before) return;
    const head = this.head.current!, height = head.getBoundingClientRect().height;
    const frame = (height: number) => ({ height: height + "px", alignContent: "flex-start", overflow: "clip" });
    this.motion.push(head.animate([frame(before.height), frame(height)], how));
    const label = head.querySelector<HTMLElement>("[data-keep]");
    const pc = label?.parentElement;
    const old = pc && before.parts.get(pc);
    if (label && pc && old) {
      // Keep the final flex footprint while the connection label opens or closes.
      const end = pc.getBoundingClientRect();
      const size = (box: DOMRect) => ({
        width: box.width + "px", marginInlineEnd: end.width - box.width + "px",
        height: box.height + "px", marginBottom: end.height - box.height + "px", overflow: "clip",
      });
      const width = label.getBoundingClientRect().width + "px";
      this.motion.push(label.animate([{ minWidth: width, maxWidth: width }, { minWidth: width, maxWidth: width }], how));
      this.motion.push(pc.animate([size(old), size(end)], how));
    }
    // In a single flex line, centering depends on the animated height.
    // Read it at the start height so the first frame matches the old card.
    const start = measure(head).parts;
    const end = pc && start.get(pc);
    for (const [el, to] of start) {
      const from = before.parts.get(el);
      if (!from) {
        this.motion.push(el.animate([{ opacity: 0 }, { opacity: 1 }], how));
        continue;
      }
      const nested = el === label && old && end;
      const x = from.x - to.x - (nested ? old.x - end.x : 0);
      const y = from.y - to.y - (nested ? old.y - end.y : 0);
      const scale = el.matches("h2") ? from.height / to.height : 1;
      const width = el.hasAttribute("data-open-pc") ? from.width / to.width : scale;
      const height = el.hasAttribute("data-open-pc") ? from.height / to.height : scale;
      const transform = `translate(${x}px, ${y}px) scale(${width}, ${height})`;
      this.motion.push(el.animate([{ transformOrigin: "0 0", transform }, { transformOrigin: "0 0", transform: "none" }], how));
    }
  }

  render() {
    const { id, short, children } = this.props;
    return <div ref={this.head} data-store={headOf(id)} className={`${styles.title} ${short ? styles.line : ""} ${drop.head}`}>{children}</div>;
  }
}

// The card of one backup.
// Keep event handlers current without redrawing unchanged cards on each list update.
export default class JobCard extends Component<Props> {
  private actions: Pick<Props, "onAct" | "onChecked" | "onSettings" | "onFold" | "onPlace" | "onTell" | "onRemove"> = {
    onAct: (...args) => this.props.onAct(...args),
    onChecked: (checked) => this.props.onChecked(checked),
    onSettings: () => this.props.onSettings(),
    onFold: () => this.props.onFold(),
    onPlace: (...args) => this.props.onPlace(...args),
    onTell: (what) => this.props.onTell(what),
    onRemove: () => this.props.onRemove(),
  };

  render() {
    return <Card {...this.props} {...this.actions} />;
  }
}

const Card = memo(function Card({ job, pc, online, checked, hint, form, open, short, added, popping, leaving, hidden, onAct, onChecked, onSettings, onFold, onPlace, onTell, onRemove }: Props) {
  const [show] = useShow(job.id), { box, ...lying } = useLying(job, short);
  const gardener = useGardener();
  const home = useRef<HTMLElement | null>(null), lines = linesOf(job), marks = useMarks(home, !short && may("edit") && lines.some((one) => one.to), job.id, true);
  const { frame, held, row, several, shown } = useDragged(job, lying, lines, { folded: short, partyOf: (id) => (marks.ids.includes(id) ? marks.ids : [id]), onBegin: () => marks.mark([]) });
  const place = useCallback((el: HTMLElement | null) => { home.current = el; box(el); frame(el); }, [box, frame]); // eggs are dragged from the head of a folded card too
  useHead(job);
  const busy = job.status === "running" || job.status === "queued";
  const activity = job.status === "queued" ? "차례 기다림" : busy ? job.trying ? "백업 테스트 중" : "백업 중" : "";
  const start = block(activity || (job.draft && (job.wrong?.length ? "잘못된 설정" : "설정 필요")), busy);
  const run = job.returned && !activity ? block("되살린 카드 확인 필요") : start;
  const settings = buttonState(job.status === "running" && !job.trying ? "백업 중 (다음 백업부터 적용)" : activity, "busy", true);
  const problems = busy ? [] : [...new Set([...(job.wrong ?? []), ...(checked?.problems ?? [])])];
  const bad = problems.length > 0;
  const tight = Math.max(0, ...Object.values(job.rooms ?? {}).map((r) => r.short));
  const fresh = job.draft && !job.log.length;
  const card = `${styles.job} ${bad ? styles.wrong : job.draft ? styles.unset : ""} ${trouble(job) ? styles.trouble : ""} ${popping ? styles.pop : ""} ${leaving ? styles.leaving : ""}`;
  const cancel = job.cancel && may("edit") && <button {...buttonState(job.cancel === "going" ? "취소 중" : activity, "busy", job.cancel !== "going")} onClick={() => onAct("POST", "/cancel")}><Sign of="stop" /><Steady of={["지금 백업", "취소", "취소 중"]} now={job.cancel === "going" ? "취소 중" : "취소"} /></button>;
  const [known, setKnown] = useFold(`spots ${job.id}`, true);
  // Open settings ask before they close, as with their own button.
  const turnSettings = () => (open ? home.current!.querySelector<HTMLButtonElement>("[data-close]")!.click() : onSettings());
  return (
    <Together value={several}><li ref={place} id={job.id} data-kind={job.type} data-line={short || undefined} className={card} inert={leaving} hidden={hidden}>
      <div className={styles.badges}>
        {added && <span className={`${styles.new} ${styles.newCard}`}>NEW<span>백업 카드</span></span>}
        {tight > 0 && <span className={`${styles.new} ${tight === 2 ? styles.bad : styles.need} ${styles.tight}`}>{tight === 2 ? "용량 부족" : "용량 얼마 안 남음"}</span>}
        {job.returned && (short
          ? <button type="button" className={`${styles.new} ${styles.need} ${styles.held}`} title="카드 열기" onClick={onFold}>되살린 카드 확인 필요</button>
          : <span className={`${styles.new} ${styles.need} ${styles.held}`}>되살린 카드 확인 필요</span>)}
        {job.hold && (short
          ? <button type="button" className={`${styles.new} ${styles.need} ${styles.held}`} title="카드 열기" onClick={onFold}>자동 삭제 멈춤</button>
          : <span className={`${styles.new} ${styles.need} ${styles.held}`}>자동 삭제 멈춤</span>)}
        <Ends job={job} className={`${styles.new} ${styles.need} ${styles.tight}`} />
        {bad && (may("edit")
          ? <button type="button" className={styles.new + " " + styles.bad} title="설정 열기" {...settings} onClick={onSettings}>BAD</button>
          : <span className={styles.new + " " + styles.bad}>BAD</span>)}
      </div>
      {may("edit") && <Checkup job={job} busy={busy || !online} onChecked={onChecked} />}
      <CardHead id={job.id} short={short}>
        <Heading job={job} pc={pc} online={online} wrong={bad} short={short} lying={lying} held={held} onSettings={onSettings} />
        {job.draft && (may("edit")
          ? <button type="button" className={styles.setup} title="설정 열기" {...settings} onClick={onSettings}>설정 필요</button>
          : <span className={styles.setup}>설정 필요</span>)}
        {short && <Brief job={job} wrong={problems} />}
        {short && (cancel || (may("edit") && !job.draft && <button className={styles.once} {...run} onClick={() => onAct("POST", "/run")}><Sign of="run" />지금 백업</button>))}
        {!short && <Switch job={job} off={!may("edit")} onChange={(enabled) => onAct("PUT", "", { enabled })} />}
        {!short && may("edit") && <button data-settings data-tour="settings" {...settings} aria-expanded={open} className={job.draft || bad ? styles.point : undefined} onClick={turnSettings}><span><Sign of="settings" />설정</span></button>}
        <Arrow open={!short} onTurn={onFold} />
      </CardHead>
      {/* Open settings stay in the page when the card is folded, and keep what was typed. */}
      <Fold open={!short} lazy={!form}><div className={styles.body}>
      {/* Everything there is to press stands here; what comes below is only to look at. */}
      <div className={styles.corner}>
        <News job={job} hint={hint} hidden={job.status === "disconnected" && !!checked?.problems?.length} />
        <div className={styles.row}>
          <Eggs job={job} lying={lying} held={held} />
          {/* What starts something, and what only shows something. */}
          <div className={styles.sets}>
            {(cancel || may("edit")) && (
              <div className={styles.set}>
                {cancel || (may("edit") && <button data-tour="run" className={styles.go} {...run} onClick={() => onAct("POST", "/run")}><Sign of="run" />지금 백업</button>)}
                {may("edit") && <button data-tour="try" {...start} onClick={() => onAct("POST", "/try")}><Sign of="try" />백업 테스트</button>}
              </div>
            )}
            <div className={styles.set}>
              <button aria-haspopup="dialog" onClick={() => onTell("process")}><Sign of="steps" />백업 프로세스</button>
              {!fresh && <button aria-haspopup="dialog" onClick={() => onTell("log")}><Sign of="log" />백업 기록</button>}
              {!fresh && <button aria-haspopup="dialog" onClick={() => onTell("restore")}><Sign of="restore" />복원 방법</button>}
            </div>
          </div>
        </div>
      </div>
      <Returned job={job} />
      <Odd job={job} onAct={onAct} />
      <ChainLost job={job} />
      <Info job={job} />
      <Fold open={show.folders}><section className={`${styles.slab} ${styles.spots} ${band.box}`}>
        <Band name="백업 정보" open={known} onOpen={setKnown}><h3>백업 정보</h3></Band>
        <Fold open={known}><Where job={job} lying={lying} held={held} row={row} onOpen={onPlace} unreadable={checked?.unreadable} /></Fold>
      </section></Fold>
      {bad && <Faults problems={problems} onOpen={open ? undefined : onSettings} />}
      <Progress job={job} />
      {fresh ? <Todo job={job} onOpen={may("edit") ? onSettings : undefined} /> : <Fold open={show.log}><Log job={job} /></Fold>}
      {/* Always there, below the log: the settings open right under it. */}
      {may("edit") && <section className={`${styles.slab} ${styles.setting} ${band.box}`}><Band name="설정" open={open} onOpen={turnSettings}><h3>설정</h3></Band></section>}
      {form && <Fold open={open} enter><div className={styles.settings} data-form>{form}</div></Fold>}
      {may("delete") && <Remove name={nameOf(job)} activity={activity} onRemove={onRemove} />}
      </div></Fold>
      {shown}
      {marks.shown}
      {gardener && <Suspense><Garden job={job.id} /></Suspense>}
    </li></Together>
  );
}, (before, after) => (Object.keys(after) as (keyof Props)[]).every((key) =>
  before[key] === after[key] || ((key === "job" || key === "checked") && JSON.stringify(before[key]) === JSON.stringify(after[key]))));
