import { block, buttonState, explain, notSaved, unsaved } from "./explain";
import { useEffect, useState } from "react";
import { minuteOf, partsOfDay, type Slot, type Speed as Values, speedAt, SPEEDS } from "@/lib/speed";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import look from "./Speed.module.css";

const URL = "/api/settings/speed";
const DAY = 24 * 60;
type Row = { key: number; from: string; to: string; mb: string }; // as it is typed
type Draft = { on: boolean; rows: Row[]; rest: string };
let keys = 0;
const rowOf = ({ from, to, mb }: Slot): Row => ({ key: ++keys, from, to, mb: String(mb) });
const draftOf = ({ on, slots, rest }: Values): Draft => ({ on, rows: slots.map(rowOf), rest: rest === null ? "" : String(rest) });
const sent = ({ on, rows, rest }: Draft) => ({ on, slots: rows.map(({ from, to, mb }) => ({ from, to, mb })), rest });
const minuteNow = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const two = (n: number) => String(n).padStart(2, "0");

// How fast backups go to the clouds, by the time of day. For everything this PC sends there.
export default function Speed() {
  const [now, setNow] = useState<Draft | null>(null);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState<Values | null>(null); // what was saved last: the switch works whatever is typed below it
  useEffect(() => {
    let left = false;
    ask<Values>(URL).then((v) => { if (!left) { setKept(v); setNow(draftOf(v)); } }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, []);
  async function save(next: object, flip = false, button?: HTMLElement | null) {
    setBusy(true);
    setSaid(null);
    try {
      const v = await ask<Values>(URL, "PUT", next);
      setKept(v);
      setNow((d) => (d && flip ? { ...d, on: v.on } : draftOf(v)));
      setSaid({ text: "저장 완료", good: true });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
      notSaved(button, (e as Error).message);
    }
    setBusy(false);
  }
  const change = (next: Partial<Draft>) => { if (now && !busy) { setSaid(null); setNow({ ...now, ...next }); } };
  const set = (key: number, next: Partial<Row>) => change({ rows: now!.rows.map((r) => (r.key === key ? { ...r, ...next } : r)) });
  // A new one begins where the last one ends, so that nothing overlaps at first.
  const add = () => {
    const taken = now!.rows.flatMap(partsOfDay), isFree = (at: number) => taken.every(([a, b]) => at < a || at >= b);
    const from = [...taken.map(([, b]) => b % DAY), 9 * 60].find(isFree);
    if (from === undefined) return false;
    const to = Math.min(DAY, from + 120, ...taken.map(([a]) => a).filter((a) => a > from)) % DAY;
    const text = (at: number) => `${two(Math.floor(at / 60))}:${two(at % 60)}`;
    change({ rows: [...now!.rows, { key: ++keys, from: text(from), to: text(to), mb: "10" }] });
    return true;
  };
  const waits = said && !said.good ? said.text : "불러오는 중";
  return (
    <form className={styles.group} aria-label="클라우드 업로드 속도 제한" onInvalidCapture={unsaved} onSubmit={(e) => { e.preventDefault(); if (now && !busy) void save(sent(now), false, e.currentTarget.querySelector<HTMLElement>("[data-save]")); }}>
      <div className={styles.heading}>
        <h3>클라우드 업로드 속도 제한</h3>
        <label className={styles.toggle}><input type="checkbox" role="switch" aria-label="클라우드 업로드 속도 제한" checked={!!now?.on} onChange={(e) => (kept && !busy ? void save({ ...kept, on: e.target.checked }, true) : explain(e.currentTarget, busy ? "저장하는 중" : waits))} />{now?.on ? "켜짐" : "꺼짐"}</label>
      </div>
      <Timeline draft={now} />
      <div className={look.rows}>
        {now?.rows.map((r) => (
          <div key={r.key} className={look.row}>
            <span className={look.times}>
              <input type="time" aria-label="시작" required value={r.from} onChange={(e) => set(r.key, { from: e.target.value })} />
              <span aria-hidden="true">~</span>
              <input type="time" aria-label="끝" required value={r.to} onChange={(e) => set(r.key, { to: e.target.value })} />
            </span>
            <span className={look.speed}><input type="number" aria-label="속도" required min={SPEEDS.least} max={SPEEDS.most} value={r.mb} onChange={(e) => set(r.key, { mb: e.target.value })} />MB/s</span>
            <button type="button" className={styles.quiet} onClick={() => change({ rows: now.rows.filter((one) => one !== r) })}>삭제</button>
          </div>
        ))}
        <div className={look.row}>
          <span className={look.times}>{now?.rows.length ? "그 밖의 시간" : "하루 종일"}</span>
          <span className={look.speed}><input type="number" aria-label="그 밖의 시간 속도" min={SPEEDS.least} max={SPEEDS.most} placeholder="제한 없음" value={now?.rest ?? ""} readOnly={!now} onChange={(e) => change({ rest: e.target.value })} />MB/s</span>
        </div>
      </div>
      <dl className={look.except}><dt>적용 안 됨</dt><dd>PC에 설치한 클라우드 앱의 동기화 폴더</dd></dl>
      <div className={styles.connect}>
        <button data-save className={styles.primary} {...block(busy ? "저장하는 중" : !now && waits, busy || !now)}>저장</button>
        <button type="button" {...buttonState(!now ? waits : now.rows.length >= SPEEDS.slots && `최대 ${SPEEDS.slots}개`, "unavailable")} onClick={(e) => { if (!add()) explain(e.currentTarget, "빈 시간 없음"); }}>시간대 추가</button>
      </div>
      <p className={said?.good ? styles.ok : styles.failed} role="status">{said?.text ?? "\u00a0"}</p>
    </form>
  );
}

// The whole day at a glance: where it is slowed down, to how much, and where it is now.
function Timeline({ draft }: { draft: Draft | null }) {
  const [minute, setMinute] = useState(minuteNow);
  useEffect(() => { const timer = setInterval(() => setMinute(minuteNow()), 30_000); return () => clearInterval(timer); }, []);
  const slots = (draft?.rows ?? []).filter((r) => r.from && r.to && r.from !== r.to).map((r) => ({ from: r.from, to: r.to, mb: Number(r.mb) || 0 }));
  const speed: Values = { on: true, slots, rest: Number(draft?.rest) || null };
  const edges = [...new Set([0, DAY, ...slots.flatMap(({ from, to }) => [minuteOf(from), minuteOf(to)])])].sort((a, b) => a - b);
  const parts = edges.slice(0, -1).map((from, i) => ({ from, to: edges[i + 1], mb: speedAt(speed, from) }));
  return (
    <div className={look.day} data-off={!draft?.on || undefined} aria-hidden="true">
      <div className={look.bar}>
        {parts.map(({ from, to, mb }) => <span key={from} style={{ flexGrow: to - from }} data-limited={mb !== null || undefined}>{to - from >= 150 && <b>{mb === null ? "제한 없음" : `${mb}MB/s`}</b>}</span>)}
        <i style={{ insetInlineStart: `${(minute / DAY) * 100}%` }} />
      </div>
      <div className={look.hours}>{[0, 6, 12, 18, 24].map((h) => <span key={h}>{two(h)}:00</span>)}</div>
    </div>
  );
}
