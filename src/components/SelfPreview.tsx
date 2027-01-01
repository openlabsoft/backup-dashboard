import { useEffect, useState } from "react";
import type { OpenedView, PreviewCard, PreviewView } from "@/lib/self-types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { block } from "./explain";
import { time } from "./format";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import { SeenRows } from "./ReturnedCheck";
import { Lacks } from "./Self";
import look from "./Self.module.css";

const CHANGE = { new: "새로 생김", change: "바뀜", same: "그대로" } as const;
const WAYS: Record<string, string> = { kakao: "카카오톡", mail: "메일", telegram: "텔레그램", slack: "슬랙", discord: "디스코드", teams: "팀즈", webhook: "웹훅" };

// What a file would change, before anything is.
export default function SelfPreview({ file, onClose, onDone }: { file: OpenedView; onClose: () => void; onDone: () => void }) {
  const [view, setView] = useState<PreviewView>(), [wrong, setWrong] = useState(""), [busy, setBusy] = useState<"" | "look" | "restore">(""), [password, setPassword] = useState("");
  useEffect(() => {
    let left = false;
    ask<PreviewView>("/api/self/look", "POST", { token: file.token }).then((v) => { if (!left) setView(v); }, (e: Error) => { if (!left) setWrong(e.message); });
    return () => { left = true; };
  }, [file]);
  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !password) return;
    setBusy("look");
    setWrong("");
    try { setView(await ask<PreviewView>("/api/self/look", "POST", { token: file.token, password })); } catch (e) { setWrong((e as Error).message); }
    setBusy("");
  }
  async function restore() {
    setBusy("restore");
    setWrong("");
    try { await ask("/api/self/restore", "POST", { token: file.token }); onDone(); } catch (e) { setWrong((e as Error).message); setBusy(""); }
  }
  const many = (change: PreviewCard["change"]) => view?.cards.filter((c) => c.change === change).length ?? 0;
  const more = view ? [...view.stores.some((s) => s.change !== "same") ? [`공용 저장소 ${view.stores.filter((s) => s.change !== "same").length}개`] : [], ...view.settings, ...view.notify.map((way) => `${WAYS[way]} 알림`), `백업 기록 ${view.runs.toLocaleString()}개`] : [];
  return (
    <Popup broad kept title="되살리기 전 확인" sign="restore" onClose={onClose}>
      <div className={look.way}>
        <section><small>{file.own ? "이 PC에서 만든 파일" : "파일을 만든 PC"}</small><b data-keep>{file.from.name}</b><span>{time(file.made)}</span>{file.version !== null && <span>{`버전 ${file.version}`}</span>}</section>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>
        <section data-here><small>이 PC</small><b data-keep>{file.here.name}</b><span>지금 설정은 따로 남김</span></section>
      </div>
      {file.locked && !view?.unlocked && <form className={look.lock} onSubmit={unlock}>
        <label>파일 암호<input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button {...block(busy === "look" ? "확인 중" : !password && "파일 암호 필요", !!busy)}>비밀번호와 연결 풀기</button>
      </form>}
      {wrong && <p className={styles.failed} role="alert">{wrong}</p>}
      {!view ? !wrong && <p className={styles.soft} role="status">이 PC와 비교하는 중</p> : <>
        <dl className={look.tiles}>
          <div data-tone="new"><dt>새로 생기는 카드</dt><dd>{many("new")}</dd></div>
          <div data-tone={many("change") ? "change" : undefined}><dt>바뀌는 카드</dt><dd>{many("change")}</dd></div>
          <div><dt>그대로인 카드</dt><dd>{many("same") + view.only.length}</dd></div>
        </dl>
        <ul className={look.cards}>
          {view.cards.map((card) => <PreviewRow key={card.id} card={card} />)}
          {view.only.map((name, i) => <li key={`only ${i}`}><div className={look.head}><Sign of="cards" /><b data-keep>{name}</b><em>이 PC에만 있음, 그대로</em></div></li>)}
        </ul>
        {view.lacks.length > 0 && <section className={look.block}><h4>되살린 뒤 다시 입력할 것</h4><Lacks all={view.lacks} /></section>}
        <section className={look.block}><h4>함께 되살리는 것</h4><p className={look.chips}>{more.map((one) => <span key={one}>{one}</span>)}</p></section>
        <section className={look.block}><h4>이 PC 것을 그대로 쓰는 것</h4><p className={look.chips} data-stay>{["회원과 로그인", "PC 연결", "모바일 앱 연결"].map((one) => <span key={one}>{one}</span>)}</p></section>
        <div className={look.foot}>
          <p className={look.held}><Sign of="power" />{many("new") + many("change") ? "되살린 카드는 확인하고 켤 때까지 백업과 자동 삭제 안 함" : ""}</p>
          <button type="button" className={styles.primary} {...block(busy === "restore" && "되살리는 중", true)} onClick={() => void restore()}><Sign of="restore" />{busy === "restore" ? "되살리는 중" : "되살리기"}</button>
        </div>
      </>}
    </Popup>
  );
}

function PreviewRow({ card }: { card: PreviewCard }) {
  const [open, setOpen] = useState(false), rows = card.seen.filter((s) => s.state !== "ok"), bad = rows.filter((s) => s.state === "bad").length;
  return (
    <li data-kind={card.type}>
      <button type="button" className={look.head} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon type={card.type} /><b data-keep>{card.name}</b><em data-change={card.change}>{CHANGE[card.change]}</em>
        <span data-state={bad ? "bad" : "ok"}>{bad ? `이 PC와 안 맞는 것 ${bad}개` : "이 PC에 맞음"}</span><i aria-hidden="true"><Sign of="down" /></i>
      </button>
      {open && <SeenRows seen={card.seen} />}
    </li>
  );
}
