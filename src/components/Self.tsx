import { useCallback, useEffect, useRef, useState } from "react";
import type { Lack, OpenedView, SelfView } from "@/lib/self-types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { block, explain, invalid, notSaved } from "./explain";
import { Browse } from "./Finder";
import { time } from "./format";
import { Sign } from "./Icon";
import ReturnedCheck from "./ReturnedCheck";
import SelfPreview from "./SelfPreview";
import look from "./Self.module.css";
import { Caution } from "./Wrong";

const SHORTEST = 8; // as the program wants it
const PART = 2 * 1024 ** 2; // bytes sent at a time
const textOf = (part: Blob) => new Promise<string>((done, no) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result).replace(/^[^,]*,?/, "")); reader.onerror = () => no(new Error("파일을 읽을 수 없음")); reader.readAsDataURL(part); });
async function open(file: File) {
  for (let at = 0, upload: string | undefined; ; at += PART) {
    const last = at + PART >= file.size, answer = await ask<OpenedView & { upload: string }>("/api/self/open", "POST", { upload, part: await textOf(file.slice(at, at + PART)), last });
    if (last) return answer;
    upload = answer.upload;
  }
}

// The backup of the dashboard itself: a file with its cards and settings, one by itself every day, and putting one in.
export default function Self() {
  const [view, setView] = useState<SelfView>(), [wrong, setWrong] = useState("");
  const [opened, setOpened] = useState<OpenedView>(), [checking, setChecking] = useState(false);
  const load = useCallback(() => ask<SelfView>("/api/self").then((v) => { setView(v); setWrong(""); }, (e: Error) => setWrong(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  if (!view) return <p className={wrong ? styles.failed : styles.soft} role="status">{wrong || "불러오는 중"}</p>;
  return <>
    <p className={look.about}>대시보드의 카드와 설정을 저장해 두고, PC를 바꾸거나 새로 깔았을 때 되살립니다. 백업 파일 자체는 들어가지 않습니다.</p>
    {view.restored && <Waiting of={view.restored} onCheck={() => setChecking(true)} />}
    <Make view={view} />
    <Daily key={view.keep.dir} view={view} onView={setView} />
    <Restore view={view} onOpen={setOpened} />
    {opened && <SelfPreview file={opened} onClose={() => setOpened(undefined)} onDone={() => { setOpened(undefined); void load(); setChecking(true); }} />}
    {checking && <ReturnedCheck onClose={() => { setChecking(false); void load(); }} />}
  </>;
}

// What is still to be entered again, as its secret is not in the file.
export const Lacks = ({ all }: { all: Lack[] }) => <ul className={look.lacks}>{all.map((l) => <li key={`${l.of} ${l.id} ${l.place}`}><Sign of="link" /><b data-keep={l.of !== "notify" || undefined}>{l.name}</b><span>{l.what}</span></li>)}</ul>;

function Waiting({ of, onCheck }: { of: NonNullable<SelfView["restored"]>; onCheck: () => void }) {
  return (
    <section className={`${styles.caution} ${styles.odd}`} role="status">
      <Caution />
      <div>
        <b>{of.waiting.length ? "되살린 카드 확인 필요" : "다시 연결 필요"}</b>
        <dl>
          <div><dt>파일을 만든 PC</dt><dd data-keep>{of.from.name}</dd></div>
          <div><dt>만든 시각</dt><dd>{time(of.made)}</dd></div>
          {of.waiting.length > 0 && <div><dt>확인 전까지 멈춘 카드</dt><dd data-mark>{`${of.waiting.length}개`}</dd></div>}
        </dl>
        {of.lacks.length > 0 && <Lacks all={of.lacks} />}
      </div>
      {of.waiting.length > 0 && <button type="button" onClick={onCheck}><span>확인하고 켜기</span><small>폴더와 저장소 확인</small></button>}
    </section>
  );
}

function Make({ view }: { view: SelfView }) {
  const [locked, setLocked] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; good: boolean }>();
  async function make(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget, [first, second] = [...form.querySelectorAll<HTMLInputElement>("[type=password]")];
    if (first && first.value.length < SHORTEST) return explain(first, `${SHORTEST}자 이상 필요`);
    if (first && first.value !== second.value) return explain(second, "암호가 서로 다름");
    setBusy(true);
    setSaid(undefined);
    try {
      const r = await fetch("/api/self/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: first?.value ?? "" }) }).catch(() => null);
      if (!r) throw new Error("프로그램에 연결할 수 없음");
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? "처리 실패");
      const link = document.createElement("a");
      link.download = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "backup-dashboard-settings.json.gz");
      link.href = URL.createObjectURL(await r.blob());
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      form.reset();
      setSaid({ text: "백업 파일 받음", good: true });
    } catch (e) { setSaid({ text: (e as Error).message, good: false }); }
    setBusy(false);
  }
  return (
    <div className={styles.group}>
      <h3>카드와 설정 백업</h3>
      <p className={look.about}>카드, 공용 저장소, 알림 설정, 백업 기록을 파일 하나로 받습니다.</p>
      <dl className={look.tiles}>
        <div><dt>백업 카드</dt><dd>{view.cards}</dd></div>
        <div><dt>공용 저장소</dt><dd>{view.stores}</dd></div>
        <div data-off={!locked || undefined}><dt>비밀번호와 연결</dt><dd>{locked ? view.secrets : "빠짐"}</dd></div>
      </dl>
      <form className={look.make} onSubmit={make} onInvalidCapture={invalid}>
        <label className={styles.toggle}><input type="checkbox" role="switch" checked={locked} onChange={(e) => setLocked(e.target.checked)} />비밀번호와 연결도 암호로 잠가서 넣기</label>
        {locked && <div className={styles.across}>
          <label>파일 암호<input type="password" autoComplete="new-password" required placeholder={`${SHORTEST}자 이상`} /></label>
          <label>파일 암호 다시 입력<input type="password" autoComplete="new-password" required /></label>
        </div>}
        {!locked && <p className={look.about}>암호를 잊으면 비밀번호와 연결은 되살릴 수 없습니다.</p>}
        {locked && <p className={look.careful}><Caution />이 암호를 잊으면 비밀번호와 연결은 되살릴 수 없음</p>}
        <div className={look.foot}>
          <p className={said?.good ? styles.ok : styles.failed} role="status">{said?.text ?? "\u00a0"}</p>
          <button className={styles.primary} {...block(busy && "만드는 중", true)}><Sign of="bring" />백업 파일 받기</button>
        </div>
      </form>
    </div>
  );
}

function Daily({ view, onView }: { view: SelfView; onView: (view: SelfView) => void }) {
  const { keep } = view, [dir, setDir] = useState(keep.dir), [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const box = useRef<HTMLInputElement>(null);
  async function save(on: boolean, at = dir, button?: HTMLElement | null) {
    if (busy) return;
    if (on && !at.trim()) return box.current && (button ? notSaved : explain)(box.current, "저장할 폴더 필요");
    setBusy(true);
    setWrong("");
    try { onView(await ask<SelfView>("/api/self/keep", "PUT", { on, dir: at })); } catch (e) { setWrong((e as Error).message); notSaved(button, (e as Error).message); }
    setBusy(false);
  }
  const fault = wrong || (keep.on && keep.fault) || "";
  return (
    <div className={styles.group}>
      <div className={styles.heading}>
        <h3>매일 자동 저장</h3>
        <label className={styles.toggle}><input type="checkbox" role="switch" aria-label="매일 자동 저장" checked={keep.on} onChange={(e) => void save(e.target.checked)} />{busy ? "저장하는 중" : keep.on ? "켜짐" : "꺼짐"}</label>
      </div>
      <p className={look.about}>{`매일 저장하고 최근 ${keep.most}개를 남깁니다. 다른 드라이브를 추천합니다.`}</p>
      <form className={look.folder} onSubmit={(e) => { e.preventDefault(); void save(true, dir, e.currentTarget.querySelector<HTMLElement>("[data-save]")); }}>
        <label>저장할 폴더<input ref={box} value={dir} spellCheck={false} onChange={(e) => { setDir(e.target.value); setWrong(""); }} /></label>
        <button type="button" aria-haspopup="dialog" onClick={() => setPicking(true)}>찾아보기</button>
        {keep.on && dir.trim() !== keep.dir && <button data-save className={styles.primary} {...block(busy && "저장하는 중", true)}>저장</button>}
      </form>
      <dl className={look.facts}>
        <div><dt>마지막 저장</dt><dd>{keep.at ? time(keep.at) : "없음"}</dd></div>
        <div><dt>보관 중</dt><dd>{`${keep.many}개 (최대 ${keep.most}개)`}</dd></div>
        <div><dt>비밀번호와 연결</dt><dd>빠짐</dd></div>
      </dl>
      {fault && <p className={styles.failed} role="alert">{fault}</p>}
      {!fault && keep.on && keep.same && <p className={look.careful}><Caution />대시보드와 같은 디스크. 디스크가 고장 나면 함께 사라짐</p>}
      {picking && <Browse title="저장할 폴더" start={dir.trim()} files={false} make onClose={() => setPicking(false)} onPick={(path) => { setDir(path); setPicking(false); if (keep.on) void save(true, path); }} />}
    </div>
  );
}

function Restore({ view, onOpen }: { view: SelfView; onOpen: (file: OpenedView) => void }) {
  const [over, setOver] = useState(false), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  async function show(work: () => Promise<OpenedView>) {
    if (busy) return;
    setBusy(true);
    setWrong("");
    try { onOpen(await work()); } catch (e) { setWrong((e as Error).message); }
    setBusy(false);
  }
  const take = (file?: File | null) => { if (file) void show(() => open(file)); };
  return (
    <div className={styles.group}>
      <h3>되살리기</h3>
      <p className={look.about}>바뀌는 내용을 먼저 보여 주고, 확인한 뒤에 되살립니다.</p>
      <button type="button" className={look.drop} data-over={over || undefined} onClick={() => pick.current?.click()} {...(busy && { "aria-busy": true })}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}>
        <Sign of="restore" /><b>{busy ? "파일 읽는 중" : "대시보드 백업 파일 선택"}</b><small>또는 여기에 끌어 놓기</small>
      </button>
      <input ref={pick} type="file" hidden accept=".gz" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      {wrong && <p className={styles.failed} role="alert">{wrong}</p>}
      {view.before.length > 0 && <div className={look.before}>
        <h4>되살리기 전에 남긴 설정</h4>
        <ul>{view.before.map(({ name, at }) => <li key={name}><Sign of="log" /><span>{time(at)}</span><button type="button" onClick={() => void show(() => ask<OpenedView>("/api/self/open/before", "POST", { name }))}>열기</button></li>)}</ul>
      </div>}
    </div>
  );
}
