import { invalid, block, explain, missing, buttonState } from "./explain";
import { useRef, useState } from "react";
import { DAILY_PARTS, type DailySettings } from "@/lib/daily";
import type { HookName, NotifyView } from "@/lib/types";
import type { WeeklySettings } from "@/lib/weekly";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Caption from "./Caption";
import look from "./Daily.module.css";
import { Languages } from "./Language";
import { KeyFile, Phones } from "./Phones";
import { resize } from "./resize";

const GMAIL = "smtp.gmail.com";
const KAKAO_APPS = "https://developers.kakao.com/console/app";
const GOOGLE_PASSWORDS = "https://myaccount.google.com/apppasswords";

const STATE = {
  none: { text: "연결 안 됨", tone: styles.off },
  ok: { text: "연결됨", tone: styles.ok },
  expired: { text: "다시 연결 필요", tone: styles.failed },
};

const call = (method: string, path: string, body?: unknown) => ask<{ url?: string; message?: string }>(`/api/notify/${path}`, method, body);

const Source = ({ url, of, label }: { url: string; of: string; label?: string }) => <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label ? `${label} (새 창)` : `${of} 열기 (새 창)`}>{label ?? "열기"}</a>;

type FieldProps = { text: string; example?: string; children?: React.ReactNode } & React.InputHTMLAttributes<HTMLInputElement>;
function Field({ text, example, children, ...input }: FieldProps) {
  return (
    <div className={styles.field}>
      <div className={styles.head}><label htmlFor={`notify-${input.name}`}><Caption text={text} example={example} /></label>{children}</div>
      <input id={`notify-${input.name}`} autoComplete="off" spellCheck={false} {...input} />
    </div>
  );
}

const NAMES = { mail: "메일", slack: "슬랙", discord: "디스코드", telegram: "텔레그램", teams: "팀즈", webhook: "웹훅", kakao: "카카오톡", phone: "백업 대시보드 앱" };
type WayName = keyof typeof NAMES;
const TABS = (Object.keys(NAMES) as WayName[]).filter(w => w !== "phone"); // the app has a popup of its own, see AppLink.tsx
const displayOrder: WayName[] = ["phone", ...TABS];

type WayProps = { revoking?: boolean; way: WayName; hidden: boolean; title: string; on: boolean; saved: boolean; children: React.ReactNode; more?: React.ReactNode };

// One way of being told: its switch, its fields, saving and a message to try it.
function Way({ revoking, way, hidden, title, on, saved, children, more }: WayProps) {
  const [said, setSaid] = useState<{ text: string; good?: boolean }>();
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const edits = useRef(0);
  const [confirmed, setConfirmed] = useState<boolean>();
  const showSaved = !changed && (confirmed ?? saved);
  const [sure, setSure] = useState(false);
  const [round, setRound] = useState(0); // the fields start afresh once the settings were removed
  async function run(work: () => Promise<string>, meanwhile: string) {
    setBusy(true);
    setSaid({ text: meanwhile });
    try {
      setSaid({ text: await work(), good: true });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
    setBusy(false);
  }
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const revision = edits.current;
    const empty = [...form.querySelectorAll<HTMLInputElement>("input[required]")].find((field) => !field.value.trim());
    if (empty) { setConfirmed(false); return missing(empty); }
    void run(async () => {
      try { await call("PUT", way, Object.fromEntries(new FormData(form))); }
      catch (error) { setConfirmed(false); throw error; }
      setConfirmed(revision === edits.current);
      setChanged(false);
      for (const secret of form.querySelectorAll<HTMLInputElement>("[data-secret]")) { secret.value = ""; if (secret.type === "file") secret.dispatchEvent(new Event("change", { bubbles: true })); }
      return "저장 완료";
    }, "저장하는 중");
  };
  const flip = (next: boolean) => run(async () => {
    await call("PUT", way, { on: next });
    return next ? "켜짐" : "꺼짐";
  }, "바꾸는 중");
  const forget = () => {
    setSure(false);
    void run(async () => {
      await call("DELETE", way);
      setConfirmed(false);
      setChanged(false);
      setRound((n) => n + 1);
      return "삭제 완료";
    }, "지우는 중");
  };
  return (
    <form onInvalidCapture={(e) => { setConfirmed(false); invalid(e); }} hidden={hidden} className={styles.group} aria-label={title} onSubmit={save} onInput={(e) => { if ((e.target as HTMLInputElement).type !== "checkbox" || (way === "phone" && (e.target as HTMLInputElement).name)) { edits.current++; setChanged(true); setSaid(undefined); } }}>
      <div className={styles.heading}>
        <h3>{title}</h3>
        <label className={styles.toggle}>
          <input type="checkbox" role="switch" aria-label={title} checked={on} disabled={way !== "phone" && busy} onChange={(e) => busy ? explain(e.currentTarget, "진행 중") : saved ? flip(e.target.checked) : explain(e.currentTarget, "저장 후 사용 가능")} />
          {on ? "켜짐" : "꺼짐"}
        </label>
      </div>
      <div key={round} className={styles.fields}>{children}</div>
      <div className={styles.connect}>
        <button type="submit" className={`${styles.primary} ${look.save}`} {...buttonState(busy && "진행 중", "busy")}>
          <span aria-hidden={showSaved}>저장</span>
          <span aria-hidden={!showSaved}>저장됨</span>
        </button>
        {more}
        <button type="button" {...block(busy ? "진행 중" : (!saved || changed) && "저장 후 사용 가능", busy)} onClick={() => run(async () => (await call("POST", `${way}/test`)).message!, "보내는 중")}>시험으로 보내기</button>
        {saved && (sure
          ? <><button type="button" className={styles.danger} {...buttonState(busy && "진행 중", "busy")} onClick={forget}>정말 지우기</button><button type="button" className={styles.quiet} onClick={() => setSure(false)}>취소</button></>
          : <button type="button" className={styles.quiet} {...buttonState(busy && "진행 중", "busy")} onClick={() => setSure(true)}>설정 지우기</button>)}
      </div>
      <p className={said?.good === false ? styles.failed : said?.good ? styles.ok : styles.soft} role="status">{sure && revoking ? "폰 해제가 끝날 때까지 키 보관" : said?.text ?? (changed ? "저장하지 않은 변경 있음" : "")}</p>
    </form>
  );
}

// Those where only a secret address has to be pasted.
const HOOKS: Record<HookName, string> = {
  slack: "https://api.slack.com/apps",
  discord: "https://support.discord.com/hc/en-us/articles/228383668",
  teams: "https://support.microsoft.com/office/8ae491c7-0394-4861-ba59-055e33f75498",
  webhook: "",
};
const MARK: Record<HookName, string> = { slack: "슬랙", discord: "디스코드", teams: "팀즈", webhook: "웹훅" };

function Settings({ view }: { view: NotifyView }) {
  const { kakao, mail, telegram } = view;
  const [part, setPart] = useState<WayName>(() => TABS.find((w) => view[w].on) ?? "mail");
  const [note, setNote] = useState({ text: "", at: kakao.connection });
  const [sender, setSender] = useState(mail.user);
  const gmail = mail.host === GMAIL && "gmail.com".startsWith((sender.split("@")[1] ?? "").trim().toLowerCase()); // also while it is still being typed
  const say = (text: string) => setNote({ text, at: kakao.connection });
  async function connect() {
    say("");
    const page = window.open("", "_blank"); // opened before waiting, or the browser blocks it
    try {
      const { url } = await call("POST", "kakao/connect");
      if (!page) return say("새 창 차단됨. 브라우저에서 이 페이지의 팝업 허용 필요");
      page.opener = null;
      page.location.replace(url!);
      say("새 창에서 카카오 로그인과 허용 대기 중");
    } catch (e) {
      page?.close();
      say((e as Error).message);
    }
  }
  return (
    <div data-box className={look.ways}>
      <div className={styles.tabs} role="group" aria-label="알림 종류">
        {TABS.map((w) => <button key={w} type="button" aria-pressed={part === w} onClick={(e) => { if (w !== part) resize(e.currentTarget, () => setPart(w)); }}>{NAMES[w]}{view[w].on && <span aria-label="켜짐"> ✓</span>}</button>)}
      </div>
      <Way way="mail" hidden={part !== "mail"} title="메일 알림" on={mail.on} saved={!!mail.user}>
        <Field required name="user" text="보내는 메일 주소" defaultValue={mail.user} onInput={(e) => setSender(e.currentTarget.value)} inputMode="email" />
        <Field required={!mail.hasPassword} name="password" data-secret="" text="앱 비밀번호" example={mail.hasPassword ? "저장되어 있음" : ""} placeholder={mail.hasPassword ? "•".repeat(16) : undefined} className={styles.secret}><Source url={GOOGLE_PASSWORDS} of="앱 비밀번호" /></Field>
        <Field name="to" text="받는 메일 주소" defaultValue={mail.to} inputMode="email" />
        <div hidden={gmail}><Field name="host" text="메일 서버" defaultValue={mail.host} /></div>
      </Way>
      <Way way="kakao" hidden={part !== "kakao"} title="카카오톡 알림" on={kakao.on} saved={!!kakao.restKey} more={<><button type="button" {...block(!kakao.restKey && "저장 후 사용 가능")} onClick={connect}>카카오 연결</button><span className={`${styles.dot} ${STATE[kakao.connection].tone}`}>{STATE[kakao.connection].text}</span></>}>
        <Field required name="restKey" text="REST API 키" defaultValue={kakao.restKey}><Source url={KAKAO_APPS} of="REST API 키" /></Field>
        <Field name="clientSecret" data-secret="" text="클라이언트 시크릿" example={kakao.hasSecret ? "저장되어 있음" : ""} placeholder={kakao.hasSecret ? "•".repeat(32) : undefined} className={styles.secret}><Source url={KAKAO_APPS} of="클라이언트 시크릿" /></Field>
        <div className={styles.field}>
          <Caption text="리다이렉트 URI" />
          <p className={styles.copy}>{kakao.redirect}</p>
        </div>
        {note.text && note.at === kakao.connection && <p className={styles.soft} role="status">{note.text}</p>}
      </Way>
      <Way way="telegram" hidden={part !== "telegram"} title="텔레그램 알림" on={telegram.on} saved={telegram.hasToken}>
        <Field required={!telegram.hasToken} name="token" data-secret="" text="봇 토큰" example={telegram.hasToken ? "저장되어 있음" : ""} placeholder={telegram.hasToken ? "•".repeat(35) : undefined} className={styles.secret}><Source url="https://t.me/BotFather" of="봇 토큰" /></Field>
        <Field key={telegram.chat} name="chat" text="대화방 번호" defaultValue={telegram.chat} />
      </Way>
      {(Object.keys(HOOKS) as HookName[]).map((w) => (
        <Way key={w} way={w} hidden={part !== w} title={`${MARK[w]} 알림`} on={view[w].on} saved={view[w].hasUrl}>
          <Field required={!view[w].hasUrl} name="url" data-secret="" text="웹훅 주소" example={view[w].hasUrl ? "저장되어 있음" : ""} placeholder={view[w].hasUrl ? "•".repeat(35) : undefined} className={styles.secret}>{HOOKS[w] && <Source url={HOOKS[w]} of="웹훅 주소" />}</Field>
        </Way>
      ))}
    </div>
  );
}

// The app on a phone does more than tell. It is saved like the other ways, and follows the same language, report and kinds of notices.
export function PhoneApp({ view: { phone } }: { view: NotifyView }) {
  return (
    <div data-box className={look.ways}>
      <Way way="phone" revoking={phone.list.some(p => p.leaving || p.paired)} hidden={false} title="백업 대시보드 앱 알림" on={phone.on} saved={phone.hasKey}>
        <KeyFile has={phone.hasKey}><Source url="https://console.firebase.google.com/project/_/settings/serviceaccounts/adminsdk" of="파이어베이스 계정 키 파일" label="키 받는 곳 바로가기" /></KeyFile>
        <Phones view={phone} />
      </Way>
    </div>
  );
}

// Where the daily report can go: every way that is set up, also one that is off for the single backups. And where it goes.
const isSet = (view: NotifyView, w: WayName) => (w === "mail" ? !!view.mail.user : w === "kakao" ? view.kakao.connection === "ok" : w === "telegram" ? view.telegram.hasToken : w === "phone" ? view.phone.hasKey && view.phone.list.length > 0 : view[w].hasUrl);
const chosenWays = (view: NotifyView, which: "daily" | "weekly") => (Object.keys(NAMES) as WayName[]).filter((w) => isSet(view, w) && (view[which].ways?.includes(w) ?? view[w].on));
function Receivers({ view, ways, onPick }: { view: NotifyView; ways: WayName[]; onPick: (ways: WayName[]) => void }) {
  return (
    <fieldset className={look.parts}>
      <legend>받을 곳</legend>
      {displayOrder.map((w) => <label key={w} data-off={!isSet(view, w) || undefined}><input type="checkbox" checked={ways.includes(w)} onChange={(e) => !isSet(view, w) ? explain(e.currentTarget, "설정 필요") : onPick(e.target.checked ? [...ways, w] : ways.filter((one) => one !== w))} />{NAMES[w]}</label>)}
    </fieldset>
  );
}

// One notice a day about the day before. It goes to the ways chosen here.
function DailyReport({ view }: { view: NotifyView }) {
  const [said, setSaid] = useState("");
  const { on, time, skip, parts } = view.daily, ways = chosenWays(view, "daily");
  const save = (next: Partial<DailySettings>) => { setSaid(""); ask("/api/daily", "PUT", next).catch((e: Error) => setSaid(e.message)); };
  return (
    <div className={styles.group} aria-label="일일 보고서" role="group">
      <div className={styles.heading}>
        <h3>일일 보고서 받기</h3>
        <label className={styles.toggle}><input type="checkbox" role="switch" aria-label="일일 보고서" checked={on} onChange={(e) => save({ on: e.target.checked })} />{on ? "켜짐" : "꺼짐"}</label>
      </div>
      <div className={look.set}>
        <label>받을 시각<input type="time" value={time} onChange={(e) => e.target.value && save({ time: e.target.value })} /></label>
        <label className={look.skip}><input type="checkbox" checked={!!skip} onChange={(e) => save({ skip: e.target.checked })} /><span>아무 일 없는 날은 건너뛰기</span></label>
      </div>
      <Receivers view={view} ways={ways} onPick={(ways) => save({ ways })} />
      <fieldset className={look.parts}>
        <legend>넣을 내용</legend>
        <label><input type="checkbox" checked readOnly onClick={(e) => explain(e.currentTarget, "항상 포함")} />성공, 실패 개수</label>
        <label><input type="checkbox" checked readOnly onClick={(e) => explain(e.currentTarget, "항상 포함")} />남은 용량</label>
        {DAILY_PARTS.map(([id, name]) => <label key={id}><input type="checkbox" checked={parts.includes(id)} onChange={(e) => save({ parts: e.target.checked ? [...parts, id] : parts.filter((p) => p !== id) })} />{name}</label>)}
      </fieldset>
      <p className={styles.failed} role="alert">{said || "\u00a0"}</p>
    </div>
  );
}

// One notice a week: how many backups went well or not, which cards failed, and the room left.
const WEEK = [[1, "월"], [2, "화"], [3, "수"], [4, "목"], [5, "금"], [6, "토"], [0, "일"]] as const;
function Weekly({ view }: { view: NotifyView }) {
  const [said, setSaid] = useState<{ text: string; good?: boolean }>({ text: "" });
  const [busy, setBusy] = useState(false);
  const { on, day, time } = view.weekly, ways = chosenWays(view, "weekly");
  const save = (next: Partial<WeeklySettings>) => { setSaid({ text: "" }); ask("/api/weekly", "PUT", next).catch((e: Error) => setSaid({ text: e.message })); };
  async function send() {
    setBusy(true);
    setSaid({ text: "보내는 중", good: true });
    try { setSaid({ text: (await ask<{ message: string }>("/api/weekly/send", "POST")).message, good: true }); }
    catch (e) { setSaid({ text: (e as Error).message }); }
    setBusy(false);
  }
  return (
    <div className={styles.group} aria-label="주간 요약" role="group">
      <div className={styles.heading}>
        <h3>주간 요약 받기</h3>
        <label className={styles.toggle}><input type="checkbox" role="switch" aria-label="주간 요약" checked={on} onChange={(e) => save({ on: e.target.checked })} />{on ? "켜짐" : "꺼짐"}</label>
      </div>
      <div className={look.set}>
        <fieldset className={look.week}>
          <legend>받을 요일</legend>
          <div>{WEEK.map(([id, name]) => <label key={id}><input type="radio" name="weekly-day" checked={day === id} onChange={() => save({ day: id })} />{name}</label>)}</div>
        </fieldset>
        <label>받을 시각<input type="time" value={time} onChange={(e) => e.target.value && save({ time: e.target.value })} /></label>
      </div>
      <Receivers view={view} ways={ways} onPick={(ways) => save({ ways })} />
      <div className={styles.connect}>
        <button type="button" {...block(busy ? "보내는 중" : !ways.length && "받을 곳 없음", busy)} onClick={send}>지금 보내기</button>
      </div>
      <p className={said.good ? styles.ok : styles.failed} role="status">{said.text || "\u00a0"}</p>
    </div>
  );
}

// Something is on that cannot send.
export const unheard = ({ kakao }: NotifyView) => kakao.on && kakao.connection !== "ok";

// Notices are written by the program, which does not know the language of a browser: they come in that of the operating system, or in one that is picked.
function Speech({ view }: { view: NotifyView }) {
  const [said, setSaid] = useState("");
  const now = view.chosen ? view.language : null;
  const [mine, setMine] = useState<string | null>(); // shown at once, until the program has it too
  if (mine === now) setMine(undefined);
  const save = (next: string | null) => { setSaid(""); setMine(next); call("PUT", "language", { language: next }).catch((e: Error) => { setMine(undefined); setSaid(e.message); }); };
  return (
    <div className={styles.group}>
      <Languages name="알림 언어" os={view.os} value={mine === undefined ? now : mine} onPick={save} />
      {said && <p className={styles.failed} role="alert">{said}</p>}
    </div>
  );
}

// How every backup ended can be told outside this page too. For the whole program, not for each card.
export default function Notify({ view }: { view: NotifyView }) {
  return (
    <>
      <Settings view={view} />
      <Speech view={view} />
      <DailyReport view={view} />
      <Weekly view={view} />
    </>
  );
}
