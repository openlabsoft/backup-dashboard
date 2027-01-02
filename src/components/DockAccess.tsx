import { useRef } from "react";
import { copy } from "./copy";
import styles from "./DockAccess.module.css";
import { explain } from "./explain";
import { Sign } from "./Icon";

// One line that somebody takes along. What is copied is what is read there.
export function Copied({ name, more, children, go }: { name: string; more?: boolean; children: React.ReactNode; go?: React.ReactNode }) {
  const text = useRef<HTMLElement>(null);
  return <div className={styles.line} data-more={more || undefined}>
    <small>{name}</small><code ref={text} dir="ltr">{children}</code>
    <span>{go}<button type="button" aria-label={`${name} 복사`} onClick={(e) => { const on = e.currentTarget; void copy(text.current!.textContent!).then((done) => explain(on, done ? "복사 완료" : "복사 실패", 1500, undefined, !done)); }}><Sign of="copy" />복사</button></span>
  </div>;
}

export const openWord = (on: boolean) => (on ? "지금 열림" : "도커가 켜지면 열림");
// Where the program of a container answers, on the PC with that Docker and for others in the same network. on: it does so now; before that the addresses are those it will have. host: of that PC at home. far: this page is about the Docker of another PC. short: beside what was kept, with a title of its own, and without what the group of the settings tells as long as that is unfolded.
export default function DockAccess({ type, port, host, open, on, far, blocked, accounts, short }: { type: string; port: number; host?: string; open: boolean; on: boolean; far: boolean; blocked?: boolean; accounts?: string[]; short?: boolean }) {
  const web = type === "gitea", home = `127.0.0.1:${port}`, out = open && host ? `${host}:${port}` : "", url = (to: string) => (web ? `http://${to}/` : to);
  const no = on ? "" : openWord(false);
  const go = (to: string, away = false) => web && (no || away
    ? <button type="button" className={styles.go} onClick={(e) => explain(e.currentTarget, no || "도커가 있는 PC의 브라우저에서만 열림")}><Sign of="open" />열기</button>
    : <a className={styles.go} href={url(to)} target="_blank" rel="noopener noreferrer"><Sign of="open" />열기</a>);
  return <div className={styles.box} data-access={short ? "short" : "all"}>
    {short && <p className={styles.head}><b>접속 방법</b><em data-on={on || undefined}>{openWord(on)}</em></p>}
    <Copied name="도커가 있는 PC" go={go(home, far)}><span data-keep>{url(home)}</span></Copied>
    {out ? <Copied name="다른 PC" go={go(out)}><span data-keep>{url(out)}</span></Copied> : <div className={styles.line}><small>다른 PC</small><p>{open ? "그 PC의 네트워크 주소를 알 수 없음" : "다른 PC에서도 접속이 꺼짐"}</p></div>}
    {web ? <Copied name="git 주소" more><span data-keep>{url(out || home)}</span>사용자/저장소.git</Copied> : <Copied name="p4 명령" more><span data-keep>{`p4 set P4PORT=${out || home}`}</span></Copied>}
    <div className={styles.line} data-more>
      <small>로그인</small>
      <p>{accounts?.length ? <span className={styles.names}>{accounts.map((who) => <b key={who} data-keep>{who}</b>)}</span> : null}<span>{web ? "백업할 때의 아이디와 비밀번호" : "백업할 때의 비밀번호로 로그인하고 새 워크스페이스 만들기"}</span></p>
    </div>
    {on && out && blocked && <div className={styles.wall}><b>윈도우 방화벽이 다른 PC를 막고 있음</b><p>도커가 있는 PC에서 PowerShell을 관리자로 열어 실행. 같은 네트워크의 기기만 허용</p><Copied name="방화벽 열기"><span data-keep>{`New-NetFirewallRule -DisplayName "Backup Dashboard Docker ${port}" -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -RemoteAddress LocalSubnet`}</span></Copied></div>}
  </div>;
}
