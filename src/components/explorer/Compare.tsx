import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Compared, CompareAsk, CompareKind, CompareLine, CompareSide, ExploreEntry } from "@/lib/explore-types";
import { ask } from "../ask";
import { Tiny } from "../Egg";
import { bytes, time } from "../format";
import { Sign } from "../Icon";
import Popup from "../Popup";
import styles from "./Compare.module.css";
import { ALONE, isMate, matesOf, older, stampOf } from "./mates";
import Picture from "./Picture";
import type { Explorer } from "./state";
import { Outside } from "./Windows";

// Two backups side by side: which files came, changed and went. Nothing is changed by it.
const KINDS: [CompareKind, string][] = [["added", "늘어남"], ["changed", "바뀜"], ["gone", "지워짐"]], WORD = Object.fromEntries(KINDS) as Record<CompareKind, string>;
const SORTS: ["name" | "size", string][] = [["name", "이름순"], ["size", "차이 큰 순"]];
const signed = (n: number) => (n ? `${n > 0 ? "+" : "-"}${bytes(Math.abs(n))}` : "");
type Look = { kind?: CompareKind; sort: "name" | "size"; word: string };
type Got = { of: string; look?: Look; its?: Compared; seen?: number; problem?: string };

// Asked again while it is still at work.
async function askFor(pc: string, body: CompareAsk, gone: () => boolean, onSeen: (seen: number) => void) {
  while (!gone()) {
    const got = await ask<Compared | { seen: number }>("/api/explore/compare", "POST", body, pc);
    if ("lines" in got) return got;
    if (!gone()) onSeen(got.seen);
  }
}

export default function Compare({ x, pc, path, its, onClose }: { x: Explorer; pc: string; path: string; its: ExploreEntry[]; onClose: () => void }) {
  const [first] = its, [mates, setMates] = useState<ExploreEntry[]>(), [pair, setPair] = useState<ExploreEntry[]>(() => (its.length === 2 ? its.toSorted(older) : [])), [lost, setLost] = useState("");
  const [look, setLook] = useState<Look>({ sort: "name", word: "" }), [got, setGot] = useState<Got>({ of: "" }), typing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const begin = useEffectEvent((all: ExploreEntry[]) => {
    setMates(all);
    if (pair.length) return;
    const line = all.toSorted(older), nth = line.findIndex((one) => one.path === first.path), other = line[nth - 1] ?? line[nth + 1];
    if (other) setPair([first, other].toSorted(older)); else setLost(ALONE);
  });
  useEffect(() => {
    let gone = false;
    matesOf(pc, path, first).then((all) => { if (!gone) begin(all); }, (e: Error) => { if (!gone) { begin([]); setLost(e.message); } });
    return () => { gone = true; };
  }, [pc, path, first]);

  const [old, now] = pair, both = old && now ? `${old.path}\n${now.path}` : "", body: CompareAsk | undefined = old && now && { old: old.path, now: now.path, ...look };
  const load = useEffectEvent((gone: () => boolean) => {
    if (body) askFor(pc, body, gone, (seen) => setGot((was) => (was.of === both && was.its ? was : { of: both, seen })))
      .then((its) => { if (!gone() && its) setGot({ of: both, look, its }); }, (e: Error) => { if (!gone()) setGot({ of: both, look, problem: e.message }); });
  });
  useEffect(() => { let gone = false; load(() => gone); return () => { gone = true; }; }, [both, look]);

  // The next lines are read before the end comes into sight.
  const box = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null), shown = got.of === both ? got : undefined, all = shown?.its, next = all?.next, busy = !shown || shown.look !== look, reading = useRef(false);
  const more = useEffectEvent(() => {
    if (!body || !next || busy || reading.current) return;
    reading.current = true;
    const { of } = got;
    askFor(pc, { ...body, after: next }, () => false, () => {})
      .then((page) => { if (page) setGot((was) => (was.of === of && was.look === look && was.its?.next === next ? { of, look, its: { ...page, lines: [...was.its.lines, ...page.lines] } } : was)); }, (e: Error) => setGot({ of, look, problem: e.message }))
      .finally(() => { reading.current = false; });
  });
  useEffect(() => { box.current?.scrollTo(0, 0); }, [look, both]);
  useEffect(() => {
    if (!next || !end.current) return;
    const near = new IntersectionObserver(([one]) => { if (one.isIntersecting) more(); }, { root: box.current, rootMargin: "800px" });
    near.observe(end.current);
    return () => near.disconnect();
  }, [next]);

  const pick = (nth: number, to: string) => {
    const one = [...(mates ?? []), ...its].find((each) => each.path === to), other = pair[1 - nth];
    if (one && other) setPair(one.path === other.path ? pair.toReversed() : [one, other].toSorted(older));
  };
  const type = (word: string) => { clearTimeout(typing.current); typing.current = setTimeout(() => setLook((was) => ({ ...was, word: word.trim() })), 250); };
  useEffect(() => () => clearTimeout(typing.current), []);
  const sums = all?.sums, files = sums && KINDS.reduce((n, [kind]) => n + sums[kind].files, 0), problem = lost || shown?.problem;
  const choices = (one: ExploreEntry) => { const same = (mates ?? []).filter((each) => isMate(each, one)); return same.some((each) => each.path === one.path) ? same : [one, ...same]; };
  const notes = all ? [all.sizes && "클라우드 폴더는 크기로만 비교", all.shut && `읽을 수 없어 뺀 것 ${all.shut}개`].filter(Boolean) : [];
  return (
    <Outside>
      <Popup broad sized="compare-size" title="백업 비교" sign="swap" onClose={onClose}>
        <div className={styles.compare}>
          <div className={styles.pair}>
            {[old, now].map((one, nth) => <Side key={nth} one={one ?? (nth || lost ? first : undefined)} label={nth ? "새 백업" : "이전 백업"} side={nth ? all?.now : all?.old} choices={one && mates ? choices(one) : []} onPick={(to) => pick(nth, to)} />)}
          </div>
          {problem ? <p className={styles.wrong} role="alert">{problem}</p> : <>
            <div className={styles.sums} role="group" aria-label="바뀐 종류">
              <button type="button" aria-pressed={!look.kind} disabled={!sums} onClick={() => setLook({ ...look, kind: undefined })}><b>모두</b><strong>{files === undefined ? "" : `${files.toLocaleString()}개`}</strong><small>{sums ? `같음 ${sums.same.files.toLocaleString()}개` : ""}</small></button>
              {KINDS.map(([kind, text]) => <button key={kind} type="button" data-kind={kind} aria-pressed={look.kind === kind} disabled={!sums} onClick={() => setLook({ ...look, kind: look.kind === kind ? undefined : kind })}><b><Mark of={kind} />{text}</b><strong>{sums ? `${sums[kind].files.toLocaleString()}개` : ""}</strong><small>{sums ? signed(sums[kind].bytes) : ""}</small></button>)}
            </div>
            <div className={styles.tools}>
              <label className={styles.find}><Sign of="search" /><input type="search" placeholder="파일 이름 검색" aria-label="파일 이름 검색" spellCheck={false} autoComplete="off" onChange={(e) => type(e.target.value)} /></label>
              <div className={styles.sorts} role="group" aria-label="정렬">{SORTS.map(([id, text]) => <button key={id} type="button" aria-pressed={look.sort === id} onClick={() => setLook({ ...look, sort: id })}>{text}</button>)}</div>
            </div>
            <div ref={box} className={styles.list} aria-busy={busy} tabIndex={0} role="region" aria-label="다른 파일 목록">
              {all ? <>
                {all.lines.map((one) => <Line key={one.way} of={one} />)}
                {!all.lines.length && <p className={styles.empty}>{look.word || look.kind ? "찾은 것 없음" : "다른 파일 없음"}</p>}
                {next && <div ref={end} className={styles.wait}>여는 중</div>}
              </> : <p className={styles.empty}><i className={styles.turn} />{shown?.seen ? `비교 중. 파일 ${shown.seen.toLocaleString()}개 확인` : "비교 중"}</p>}
            </div>
            {notes.length > 0 && <p className={styles.note}>{notes.map((one) => <span key={String(one)}>{one}</span>)}</p>}
          </>}
          <small className={styles.pc}><Sign of="pc" /><span data-keep>{x.pcName(pc)}</span></small>
        </div>
      </Popup>
    </Outside>
  );
}

function Side({ one, label, side, choices, onPick }: { one?: ExploreEntry; label: string; side?: CompareSide; choices: ExploreEntry[]; onPick: (path: string) => void }) {
  if (!one) return <div className={styles.side}><span><em>{label}</em><b>여는 중</b></span></div>;
  return (
    <div className={styles.side}>
      <i>{one.file ? <Tiny of={one.file.shape} /> : <Picture of={one} size={36} />}</i>
      <span>
        <em>{label}{one.file && <u data-keep>{one.file.card.name}</u>}</em>
        {choices.length > 1 ? <select aria-label={label} value={one.path} onChange={(e) => onPick(e.target.value)}>{choices.map((each) => <option key={each.path} value={each.path}>{time(stampOf(each))}</option>)}</select> : <b>{time(stampOf(one))}</b>}
        <small data-keep title={one.name}>{one.name}</small>
        <small>{side ? `파일 ${side.files.toLocaleString()}개, ${bytes(side.bytes)}` : "\u00a0"}</small>
      </span>
    </div>
  );
}

const MARK: Record<CompareKind, string> = { added: "M12 5v14M5 12h14", changed: "M4.500 14c2.300-5 5.200-4.600 7.500-2s5.200 3 7.500-2", gone: "M5 12h14" };
const Mark = ({ of }: { of: CompareKind }) => <i className={styles.mark} data-kind={of}><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" aria-hidden="true"><path d={MARK[of]} /></svg></i>;
function Line({ of: { way, kind, before, after, by } }: { of: CompareLine }) {
  const cut = way.lastIndexOf("/") + 1, grew = (after?.bytes ?? 0) - (before?.bytes ?? 0), when = [before?.at, after?.at].map((at) => at && time(at));
  return (
    <div className={styles.line} data-kind={kind}>
      <span role="img" aria-label={WORD[kind]} title={WORD[kind]}><Mark of={kind} /></span>
      <span className={styles.name} title={way}><b data-keep>{way.slice(cut)}</b>{cut > 0 && <small data-keep>{way.slice(0, cut - 1)}</small>}</span>
      <span className={styles.size} title={when.filter(Boolean).join(" → ") || undefined}>{kind === "changed" && <>{bytes(before!.bytes)}<i>→</i>{bytes(after!.bytes)}</>}</span>
      <span className={styles.grew}>{kind !== "changed" ? signed(grew) || bytes(0) : grew ? signed(grew) : by ? "날짜만 다름" : "내용만 다름"}</span>
    </div>
  );
}
