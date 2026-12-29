import { useState } from "react";
import { LANGUAGES } from "@/i18n/languages";
import type { HookName, NotifyView } from "@/lib/types";
import styles from "./Backups.module.css";
import Caption from "./Caption";

const GMAIL = "smtp.gmail.com";
const KAKAO_APPS = "https://developers.kakao.com/console/app";
const GOOGLE_PASSWORDS = "https://myaccount.google.com/apppasswords";

const STATE = {
  none: { text: "연결 안 됨", tone: styles.off },
  ok: { text: "연결됨", tone: styles.ok },
  expired: { text: "다시 연결 필요", tone: styles.failed },
};

async function call(method: string, path: string, body: unknown = {}) {
  const r = await fetch(`/api/notify/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = await r.json().catch(() => null);
  if (!r.ok) throw new Error(answer?.error ?? "처리하지 못했습니다.");
  return answer as { url?: string; message?: string };
}

const Source = ({ url, of }: { url: string; of: string }) => <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${of} 받아 오는 곳 (새 창)`}>받아 오는 곳</a>;

type FieldProps = { text: string; example: string; children?: React.ReactNode } & React.InputHTMLAttributes<HTMLInputElement>;
function Field({ text, example, children, ...input }: FieldProps) {
  return (
    <div className={styles.field}>
      <div className={styles.head}><label htmlFor={`notify-${input.name}`}><Caption text={text} example={example} /></label>{children}</div>
      <input id={`notify-${input.name}`} autoComplete="off" spellCheck={false} {...input} />
    </div>
  );
}

const NAMES = { mail: "메일", slack: "슬랙", discord: "디스코드", telegram: "텔레그램", teams: "팀즈", webhook: "웹훅", kakao: "카카오톡" };
type WayName = keyof typeof NAMES;

type WayProps = { way: WayName; hidden: boolean; title: string; on: boolean; saved: boolean; about: string[]; children: React.ReactNode; more?: React.ReactNode };

// One way of being told: its switch, its fields, saving and a message to try it.
function Way({ way, hidden, title, on, saved, about, children, more }: WayProps) {
  const [said, setSaid] = useState<{ text: string; good?: boolean }>();
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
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
    void run(async () => {
      await call("PUT", way, Object.fromEntries(new FormData(form)));
      setChanged(false);
      for (const secret of form.querySelectorAll<HTMLInputElement>("[data-secret]")) secret.value = "";
      return "저장했습니다.";
    }, "저장하는 중");
  };
  const flip = (next: boolean) => run(async () => {
    await call("PUT", way, { on: next });
    return next ? "켰습니다." : "껐습니다.";
  }, "바꾸는 중");
  const forget = () => {
    setSure(false);
    void run(async () => {
      await call("DELETE", way);
      setChanged(false);
      setRound((n) => n + 1);
      return "지웠습니다.";
    }, "지우는 중");
  };
  return (
    <form hidden={hidden} className={`${styles.group} ${styles.way}`} aria-label={title} onSubmit={save} onInput={(e) => { if ((e.target as HTMLInputElement).type !== "checkbox") { setChanged(true); setSaid(undefined); } }}>
      <div className={styles.heading}>
        <h3>{title}</h3>
        <label className={styles.toggle}>
          <input type="checkbox" role="switch" aria-label={title} checked={on} disabled={!saved || busy} onChange={(e) => flip(e.target.checked)} />
          {on ? "켜짐" : "꺼짐"}
        </label>
      </div>
      <div className={styles.about}><p>{title}이란?</p><ul>{about.map((line) => <li key={line}>{line}</li>)}</ul></div>
      <div key={round} className={styles.fields}>{children}</div>
      <div className={styles.connect}>
        <button type="submit" className={styles.primary} disabled={busy}>저장</button>
        {more}
        <button type="button" disabled={busy || !saved || changed} title={changed ? "먼저 저장하세요." : undefined} onClick={() => run(async () => (await call("POST", `${way}/test`)).message!, "보내는 중")}>시험으로 보내기</button>
        {saved && (sure
          ? <><button type="button" className={styles.danger} disabled={busy} onClick={forget}>정말 지우기</button><button type="button" className={styles.quiet} onClick={() => setSure(false)}>취소</button></>
          : <button type="button" className={styles.quiet} disabled={busy} onClick={() => setSure(true)}>설정 지우기</button>)}
      </div>
      <p className={said?.good === false ? styles.failed : said?.good ? styles.ok : styles.soft} role="status">{said?.text ?? (changed ? "바꾼 것이 있습니다. 저장을 누르세요." : "")}</p>
    </form>
  );
}

// Those where only a secret address has to be pasted.
const HOOKS: Record<HookName, { about: string[]; example: string; url: string }> = {
  slack: { url: "https://api.slack.com/apps", example: "https://hooks.slack.com/services/…", about: [
    "슬랙 채널 하나로 보냅니다.",
    "받아 오는 곳에서 앱을 만들고 Incoming Webhooks를 켠 뒤, Add New Webhook을 눌러 채널을 고르세요. 나온 주소를 아래에 넣습니다.",
  ] },
  discord: { url: "https://support.discord.com/hc/en-us/articles/228383668", example: "https://discord.com/api/webhooks/…", about: [
    "디스코드 채널 하나로 보냅니다.",
    "디스코드에서 채널 설정 > 연동 > 웹후크로 들어가 새 웹후크를 만들고, 웹후크 URL을 복사해서 아래에 넣습니다.",
  ] },
  teams: { url: "https://support.microsoft.com/office/8ae491c7-0394-4861-ba59-055e33f75498", example: "https://….powerplatform.com/…", about: [
    "마이크로소프트 팀즈의 채널이나 채팅 하나로 보냅니다.",
    "팀즈의 워크플로(Workflows) 앱에서 웹훅 알림을 채널이나 채팅에 보내는 서식을 고르고, 다 만들면 나오는 주소를 아래에 넣습니다. 누가 보낼 수 있는지는 누구나로 정하세요.",
    "전에 쓰던 커넥터 주소는 마이크로소프트가 없앴습니다.",
  ] },
  webhook: { url: "", example: "https://내주소/받는곳", about: [
    "다른 서비스나 직접 만든 프로그램으로 보냅니다. 정한 주소에 JSON을 POST로 보냅니다.",
    "보내는 칸은 네 개입니다. title은 제목, text는 전체 글, ok는 성공인지(true, false), backup은 백업 이름입니다.",
  ] },
};
const MARK: Record<HookName, string> = { slack: "슬랙", discord: "디스코드", teams: "팀즈", webhook: "웹훅" };

function Settings({ view }: { view: NotifyView }) {
  const { kakao, mail, telegram } = view;
  const [part, setPart] = useState<WayName>(() => (Object.keys(NAMES) as WayName[]).find((w) => view[w].on) ?? "mail");
  const [note, setNote] = useState({ text: "", at: kakao.connection });
  const [sender, setSender] = useState(mail.user);
  const gmail = mail.host === GMAIL && "gmail.com".startsWith((sender.split("@")[1] ?? "").trim().toLowerCase()); // also while it is still being typed
  const say = (text: string) => setNote({ text, at: kakao.connection });
  async function connect() {
    say("");
    const page = window.open("", "_blank"); // opened before waiting, or the browser blocks it
    try {
      const { url } = await call("POST", "kakao/connect");
      if (!page) return say("새 창이 막혔습니다. 브라우저에서 이 페이지의 팝업을 허용하고 다시 누르세요.");
      page.opener = null;
      page.location.replace(url!);
      say("새 창에서 카카오에 로그인하고 허용하세요.");
    } catch (e) {
      page?.close();
      say((e as Error).message);
    }
  }
  return (
    <>
      <div className={styles.tabs} role="group" aria-label="알림 종류">
        {(Object.keys(NAMES) as WayName[]).map((w) => <button key={w} type="button" aria-pressed={part === w} onClick={() => setPart(w)}>{NAMES[w]}{view[w].on && <span aria-label="켜짐"> ✓</span>}</button>)}
      </div>
      <Way way="mail" hidden={part !== "mail"} title="메일 알림" on={mail.on} saved={!!mail.user} about={[
        "백업이 끝날 때마다 메일을 보냅니다. 폰의 메일 앱에서 알림을 켜 두면 폰에 바로 뜹니다.",
        "구글 계정에서 2단계 인증을 켠 뒤 \"앱 비밀번호\"를 만들어 넣으세요. 평소에 쓰는 구글 비밀번호가 아닙니다.",
        "구글 비밀번호를 바꾸면 앱 비밀번호도 사라지니 새로 만들어 넣으세요.",
      ]}>
        <Field name="user" text="보내는 메일 주소" example="앱 비밀번호를 만든 계정" placeholder="이름@gmail.com" defaultValue={mail.user} onInput={(e) => setSender(e.currentTarget.value)} inputMode="email" />
        <Field name="password" data-secret="" text="앱 비밀번호" example={mail.hasPassword ? "저장되어 있음. 바꿀 때만 입력" : "16글자. 저장한 뒤에는 다시 보이지 않음"} placeholder={mail.hasPassword ? "•".repeat(16) : undefined} className={styles.secret}><Source url={GOOGLE_PASSWORDS} of="앱 비밀번호" /></Field>
        <Field name="to" text="받는 메일 주소" example="비워 두면 보내는 주소로 보냄. 여러 개면 쉼표로 나눔" placeholder="이름@gmail.com" defaultValue={mail.to} inputMode="email" />
        <div hidden={gmail}><Field name="host" text="메일 서버" example="회사 메일이 구글 것이면 그대로 두고, 네이버 같은 다른 메일이면 그곳의 SMTP 서버 주소로 바꿈. 예: smtp.naver.com" defaultValue={mail.host} /></div>
        {gmail && <p className={styles.soft}>지메일이면 메일 서버는 정하지 않아도 됩니다.</p>}
      </Way>
      <Way way="kakao" hidden={part !== "kakao"} title="카카오톡 알림" on={kakao.on} saved={!!kakao.restKey} more={<><button type="button" disabled={!kakao.restKey} onClick={connect}>카카오 연결</button><span className={`${styles.dot} ${STATE[kakao.connection].tone}`}>{STATE[kakao.connection].text}</span></>} about={[
        "카카오톡의 \"나와의 채팅\"으로 보냅니다. 실패는 맨 앞에 빨간 표시가 붙습니다.",
        "카카오톡은 나에게 보낸 메시지에는 소리나 팝업 알림을 띄우지 않습니다. 채팅방을 열어야 보입니다. 폰에 바로 떠야 하면 메일 알림도 켜세요.",
        "카카오 개발자 사이트에서 앱을 하나 만들고, 카카오 로그인을 켜고, 동의항목에서 \"카카오톡 메시지 전송\"을 켜세요. 그다음 아래 칸을 채워 저장하고 카카오 연결을 누르세요.",
      ]}>
        <Field name="restKey" text="REST API 키" example="앱 > 플랫폼 키 > REST API 키" defaultValue={kakao.restKey}><Source url={KAKAO_APPS} of="REST API 키" /></Field>
        <Field name="clientSecret" data-secret="" text="클라이언트 시크릿" example={kakao.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : "REST API 키를 누르면 나오는 화면의 보안 칸"} placeholder={kakao.hasSecret ? "•".repeat(32) : undefined} className={styles.secret}><Source url={KAKAO_APPS} of="클라이언트 시크릿" /></Field>
        <div className={styles.field}>
          <Caption text="리다이렉트 URI" example="같은 화면에 아래 주소를 글자 하나 다르지 않게 등록" />
          <p className={styles.copy}>{kakao.redirect}</p>
        </div>
        {note.text && note.at === kakao.connection && <p className={styles.soft} role="status">{note.text}</p>}
      </Way>
      <Way way="telegram" hidden={part !== "telegram"} title="텔레그램 알림" on={telegram.on} saved={telegram.hasToken} about={[
        "직접 만든 텔레그램 봇이 나에게 보냅니다. 폰에 바로 뜹니다.",
        "텔레그램에서 BotFather에게 /newbot을 보내 봇을 만들고, 받은 토큰을 아래에 넣으세요.",
        "만든 봇에게 아무 말이나 먼저 보낸 뒤 저장하세요. 그 대화방을 저절로 찾습니다.",
      ]}>
        <Field name="token" data-secret="" text="봇 토큰" example={telegram.hasToken ? "저장되어 있음. 바꿀 때만 입력" : "BotFather가 준 것. 저장한 뒤에는 다시 보이지 않음"} placeholder={telegram.hasToken ? "•".repeat(35) : undefined} className={styles.secret}><Source url="https://t.me/BotFather" of="봇 토큰" /></Field>
        <Field key={telegram.chat} name="chat" text="대화방 번호" example="비워 두면 봇에게 마지막으로 말한 대화방으로 정함" defaultValue={telegram.chat} />
      </Way>
      {(Object.keys(HOOKS) as HookName[]).map((w) => (
        <Way key={w} way={w} hidden={part !== w} title={`${MARK[w]} 알림`} on={view[w].on} saved={view[w].hasUrl} about={HOOKS[w].about}>
          <Field name="url" data-secret="" text="웹훅 주소" example={view[w].hasUrl ? "저장되어 있음. 바꿀 때만 입력" : `예: ${HOOKS[w].example}`} placeholder={view[w].hasUrl ? "•".repeat(35) : undefined} className={styles.secret}>{HOOKS[w].url && <Source url={HOOKS[w].url} of="웹훅 주소" />}</Field>
        </Way>
      ))}
    </>
  );
}

// Something is on that cannot send.
export const unheard = ({ kakao }: NotifyView) => kakao.on && kakao.connection !== "ok";

// Notices are written by the program, which does not know the language of a browser.
function Speech({ language }: { language: string }) {
  const [said, setSaid] = useState("");
  return (
    <div className={styles.group}>
      <label>알림 언어
        <select value={language} onChange={(e) => { setSaid(""); call("PUT", "language", { language: e.target.value }).catch((e: Error) => setSaid(e.message)); }}>
          {LANGUAGES.map(([id, name]) => <option key={id} value={id} lang={id}>{name}</option>)}
        </select>
      </label>
      {said && <p className={styles.failed} role="alert">{said}</p>}
    </div>
  );
}

// How every backup ended can be told outside this page too. For the whole program, not for each card.
export default function Notify({ view }: { view: NotifyView }) {
  return (
    <>
      <p className={styles.soft}>백업이 성공하거나 실패하면 결과와 다음 백업 날짜를 보냅니다. 모든 백업에 함께 쓰는 설정입니다. 직접 취소한 백업은 보내지 않습니다.</p>
      <Speech language={view.language} />
      <Settings view={view} />
    </>
  );
}
