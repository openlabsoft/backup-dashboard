import { useEffect, useRef, useState } from "react";
import type { CardView, FileView, Row, TaskView } from "@/lib/disks";
import type { JobView } from "@/lib/types";
import CardPicker from "./CardPicker";
import { ask } from "./ask";
import styles from "./Disks.module.css";
import { bytes, time } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { at, may } from "./me";
import Popup from "./Popup";
import Steady from "./Steady";

export type Item = { key: string; pc: string; pcName: string; online: boolean; card: CardView; file: FileView; bytes: number | null };
type Way = "old" | "pick" | "keep";
const WAYS: [Way, string][] = [["old", "오래된 것부터"], ["pick", "백업 파일 목록"], ["keep", "보관 개수 미리 보기"]];
const NONE = "\u00a0";
const POLL = 700;
const total = (all: { bytes: number | null }[]) => all.reduce((n, one) => n + (one.bytes ?? 0), 0);

// Always in sight, here and in the window that deletes. It can be neither closed nor folded away.
export const Rule = () => <p className={styles.rule}><Sign of="check" /><b>백업으로 만든 파일만 관리</b></p>;

function Line({ item, row, box }: { item: Item; row?: Row; box?: React.ReactNode }) {
  const { card, file } = item, n = row && row.state !== "waits" && row.bytes ? row.bytes : item.bytes;
  const said = !row ? "" : row.state === "gone" ? "삭제됨" : row.state === "ok" ? "확인됨" : row.why ?? "";
  return (
    <li className={styles.line} data-kind={card.type} data-state={row?.state}>
      {box}
      <span className={styles.icon}><Icon type={card.type} /></span>
      <span className={styles.name}><b title={file.name}>{file.name}</b><small>{[nameOf(card), item.pcName, file.places.length > 1 ? `${file.places.length}곳에 저장` : ""].filter(Boolean).join(" · ")}</small></span>
      <span className={styles.when}>{time(file.at)}</span>
      <span className={styles.size}>{n === null ? NONE : bytes(n)}</span>
      <small className={styles.said}>{said || (file.last ? "마지막 성공. 삭제 불가" : NONE)}</small>
    </li>
  );
}

// Of a long list only the lines in sight are made, with some room above and below. Every line is as high as the others.
const NEAR = 12; // lines out of sight on each side
function Long({ of, className, children }: { of: number; className: string; children: (from: number, to: number) => React.ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const [{ from, to, high }, setPart] = useState({ from: 0, to: 40, high: 54 });
  const look = () => {
    const it = list.current!, high = it.querySelector<HTMLElement>(`.${styles.line}`)?.offsetHeight || 54;
    const from = Math.max(0, Math.floor(it.scrollTop / high) - NEAR), to = Math.ceil((it.scrollTop + it.clientHeight) / high) + NEAR;
    setPart((now) => (now.from === from && now.to === to && now.high === high ? now : { from, to, high }));
  };
  useEffect(() => {
    look();
    const seen = new ResizeObserver(look);
    seen.observe(list.current!);
    return () => seen.disconnect();
  }, [of]);
  const begin = Math.min(from, Math.max(0, of - NEAR)), end = Math.min(to, of);
  return (
    <ul ref={list} className={className} onScroll={look}>
      {begin > 0 && <li className={styles.gap} aria-hidden="true" style={{ height: begin * high }} />}
      {children(begin, end)}
      {end < of && <li className={styles.gap} aria-hidden="true" style={{ height: (of - end) * high }} />}
    </ul>
  );
}

// Chooses old backups, has them looked at once more, and deletes them after a last question. Nothing happens by itself.
export default function Clean({ start, items, jobs, onDone, onClose, onShow }: { start: Way; items: Item[]; jobs: JobView[]; onDone: () => void; onClose: () => void; onShow: (job: JobView) => void }) {
  const [way, setWay] = useState<Way>(start);
  const [card, setCard] = useState("");
  const [count, setCount] = useState(1);
  const [keep, setKeep] = useState<number | null>(null);
  const [big, setBig] = useState(true); // the biggest first, or the oldest
  const [picked, setPicked] = useState<string[]>([]);
  const [stage, setStage] = useState<"choose" | "check" | "sure" | "clean" | "done">("choose");
  const [chosen, setChosen] = useState<Item[]>([]); // as they were when they were chosen: what is deleted leaves the list
  const [tasks, setTasks] = useState<Record<string, TaskView>>({}); // by the PC
  const [error, setError] = useState("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);

  const can = (i: Item) => !i.file.last && i.online;
  const free = new Set(items.filter(can).map((i) => i.card.id));
  const cards = [...new Map(items.map((i) => [i.card.id, i])).values()];
  const now = cards.find((i) => i.card.id === card) ?? cards.find((i) => free.has(i.card.id)) ?? cards[0];
  const mine = items.filter((i) => i.card.id === now?.card.id).sort((a, b) => (a.file.at < b.file.at ? -1 : 1)); // the oldest first
  const old = mine.filter(can), n = Math.min(count, old.length);
  const stay = Math.min(keep ?? Math.max(1, mine.length - 1), Math.max(1, now?.card.keep ?? 1)), over = mine.slice(0, Math.max(0, mine.length - stay));
  const sorted = [...items].sort((a, b) => (big ? (b.bytes ?? 0) - (a.bytes ?? 0) : a.file.at < b.file.at ? -1 : 1));
  const marked = new Set(picked);
  const wanted = way === "old" ? old.slice(0, n) : way === "pick" ? items.filter((i) => marked.has(i.key) && can(i)) : [];
  const shown = way === "old" ? wanted : way === "keep" ? over : sorted;

  const rowOf = (i: Item) => tasks[i.pc]?.rows.find((r) => r.job === i.file.job && r.name === i.file.name);
  const rows = chosen.map((i) => ({ item: i, row: rowOf(i) }));
  const good = rows.filter(({ row }) => row?.state === "ok"), gone = rows.filter(({ row }) => row?.state === "gone");
  const busy = stage === "check" || stage === "clean", asks = stage !== "choose";

  // On every PC that has some of them, until all are through.
  const run = async (stage: "check" | "clean", files: Item[], begin: (pc: string) => Promise<TaskView>) => {
    setError("");
    setStage(stage);
    const wrong: string[] = [];
    await Promise.all([...new Set(files.map((i) => i.pc))].map(async (pc) => {
      try {
        let task = await begin(pc);
        for (;;) {
          if (left.current) return;
          const seen = task;
          setTasks((all) => ({ ...all, [pc]: seen }));
          if (task.over) return;
          await new Promise((done) => setTimeout(done, POLL));
          task = await ask<TaskView>(at(pc, `/api/disks/task/${task.id}`));
        }
      } catch (e) {
        wrong.push((e as Error).message);
      }
    }));
    if (stage === "clean") onDone();
    if (left.current) return;
    setError(wrong.join(". "));
    setStage(stage === "check" ? "sure" : "done");
  };
  const check = () => {
    setTasks({});
    setChosen(wanted);
    void run("check", wanted, (pc) => ask<TaskView>(at(pc, "/api/disks/check"), "POST", { files: wanted.filter((i) => i.pc === pc).map(({ file }) => ({ job: file.job, name: file.name })) }));
  };
  const clean = () => {
    const files = good.map(({ item }) => item);
    setChosen(files);
    void run("clean", files, (pc) => ask<TaskView>(at(pc, "/api/disks/clean"), "POST", { id: tasks[pc].id }));
  };
  const back = () => { setStage("choose"); setChosen([]); setPicked([]); setTasks({}); setError(""); };

  const pickCard = <label>백업 카드
    <CardPicker className={styles.cardPicker} value={now?.card.id ?? ""} onPick={(next) => { setCard(next); setCount(1); setKeep(null); }}
      cards={cards.map((i) => ({ id: i.card.id, name: nameOf(i.card), pc: i.pc, pcName: i.pcName }))} />
  </label>;
  const step = (value: number, least: number, most: number, set: (n: number) => void, name: string) => (
    <span className={styles.step} role="group" aria-label={name}>
      <button type="button" aria-label="줄이기" disabled={value <= least} onClick={() => set(value - 1)}>−</button><b>{`${value}개`}</b><button type="button" aria-label="늘리기" disabled={value >= most} onClick={() => set(value + 1)}>+</button>
    </span>
  );
  const job = jobs.find((j) => j.id === now?.card.id);
  const title = !asks ? "디스크 관리" : stage === "done" ? "백업 청소 결과" : "백업 청소 확인";
  return (
    <Popup wide title={title} sign="remove" danger={stage === "sure" || stage === "clean"} onClose={onClose}>
      <div className={styles.clean}>
        <Rule />
        {!asks && <div className={styles.ways} role="group" aria-label="방법">{WAYS.filter(([id]) => id !== "old" || may("delete")).map(([id, name]) => <button key={id} type="button" aria-pressed={way === id} onClick={() => setWay(id)}>{name}</button>)}</div>}
        <div className={styles.how}>
          {asks ? <p>{busy ? <><b>{stage === "check" ? "백업 파일 확인 중" : "삭제 중"}</b>{`${rows.filter(({ row }) => row && row.state !== "waits").length} / ${rows.length}`}</> : stage === "sure" ? <><b>{`${good.length}개 삭제, ${bytes(total(good.map(({ row }) => row!)))} 비움`}</b>저장 위치가 여러 곳이면 모든 곳에서 삭제. 되돌릴 수 없음</> : <b>{`${gone.length}개 삭제됨, ${bytes(total(gone.map(({ row }) => row!)))} 비움`}</b>}</p>
            : way === "old" ? <>{pickCard}<span>삭제할 개수</span>{step(n, Math.min(1, old.length), old.length, setCount, "삭제할 개수")}</>
            : way === "keep" ? <>{pickCard}<span>보관 개수</span>{step(stay, 1, Math.max(1, now?.card.keep ?? 1), setKeep, "보관 개수")}<span>{`지금 설정 ${now?.card.keep ?? 0}개`}</span></>
            : <div className={styles.ways} role="group" aria-label="순서">{([[true, "큰 것부터"], [false, "오래된 것부터"]] as const).map(([on, name]) => <button key={name} type="button" aria-pressed={big === on} onClick={() => setBig(on)}>{name}</button>)}</div>}
        </div>
        {/* Another list each time, which begins at its top: see still.ts. */}
        <Long of={asks ? rows.length : shown.length} key={asks ? "asks" : `${way} ${big} ${now?.card.id}`} className={styles.files}>{(from, to) => (asks
          ? rows.slice(from, to).map(({ item, row }) => <Line key={item.key} item={item} row={row} />)
            : shown.slice(from, to).map((item) => <Line key={item.key} item={item} box={way === "pick" && may("delete") ? <input type="checkbox" aria-label={item.file.name} disabled={!can(item)} checked={can(item) && marked.has(item.key)} onChange={(e) => setPicked(e.target.checked ? [...picked, item.key] : picked.filter((k) => k !== item.key))} /> : undefined} />)
        )}</Long>
        <footer>
          <p role="status">{error ? <em>{error}</em> : asks ? NONE : way === "keep" ? `지워질 백업 ${over.length}개, 비는 용량 ${bytes(total(over))}. 변경은 백업 설정에서` : may("delete") ? `고른 백업 ${wanted.length}개, 비는 용량 ${bytes(total(wanted))}` : NONE}</p>
          {stage === "done" ? <button type="button" onClick={back}>목록으로</button>
            : asks ? <><button type="button" disabled={busy} onClick={back}>취소</button><button type="button" className={styles.danger} disabled={busy || !good.length} onClick={clean}><Steady of={["삭제", "삭제 중"]} now={stage === "clean" ? "삭제 중" : "삭제"} /></button></>
            : way === "keep" ? <button type="button" disabled={!job} onClick={() => job && onShow(job)}>백업 카드로 이동</button>
            : may("delete") && <button type="button" className={styles.first} disabled={!wanted.length} onClick={check}>삭제할 파일 확인</button>}
        </footer>
      </div>
    </Popup>
  );
}
