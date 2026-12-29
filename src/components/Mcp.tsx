import { useEffect, useState } from "react";
import type { KeyView } from "@/lib/types";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import { time } from "./format";
import { may } from "./me";
import { ask } from "./SignIn";

const LEVELS = { view: "보기만", edit: "모든 기능" };

// What people can say once it is connected.
const SAYS = ["퍼포스 백업 설정해 줘", "백업 시작해 줘", "Gitea 백업 설정해 줘", "이 폴더를 매일 밤 E 드라이브에 백업해 줘", "어젯밤 백업 잘 됐어?", "백업을 10개까지 보관하게 바꿔 줘", "실패한 백업 있으면 이유 알려 줘"];

// Something to run or to paste, with a button that copies it.
function Command({ text }: { text: string }) {
  const [done, setDone] = useState<boolean | null>(null);
  return (
    <>
      <p className={styles.copy} style={{ whiteSpace: "pre-wrap" }}>{text}</p>
      <div className={styles.actions}><button type="button" onClick={async () => setDone(await copy(text))}>{done === null ? "복사" : done ? "복사됨" : "복사 못 함"}</button></div>
    </>
  );
}

// Keys for Claude, Codex and other programs that speak MCP. Everyone has their own.
export default function Mcp() {
  const [keys, setKeys] = useState<KeyView[]>([]);
  const [made, setMade] = useState("");
  const [said, setSaid] = useState("");
  const [sure, setSure] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let left = false;
    ask<KeyView[]>("/api/keys").then((k) => { if (!left) setKeys(k); }, (e: Error) => { if (!left) setSaid(e.message); });
    return () => { left = true; };
  }, []);
  async function run(work: () => Promise<{ key?: string; keys: KeyView[] }>) {
    setBusy(true);
    setSaid("");
    setSure("");
    try {
      const { key, keys: now } = await work();
      setKeys(now);
      setMade(key ?? "");
    } catch (e) {
      setSaid((e as Error).message);
    }
    setBusy(false);
  }
  const add = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    void run(async () => {
      const answer = await ask<{ key: string; keys: KeyView[] }>("/api/keys", "POST", Object.fromEntries(new FormData(form)));
      form.reset();
      return answer;
    });
  };
  const url = `${location.origin}/api/mcp`;
  return (
    <>
      <div className={styles.group}>
        <h3>원하는 것을 말해 보세요</h3>
        <ul className={styles.says}>{SAYS.map((one) => <li key={one}><q>{one}</q></li>)}</ul>
        <p className={styles.soft}>한 번 연결해 두면 클로드나 코덱스에 이렇게 말하는 것만으로 바로 됩니다.</p>
      </div>
      <div className={styles.group}>
        <h3>MCP로 연결하기</h3>
        <div className={styles.about}>
          <p>열쇠를 만들고, 나온 명령을 클로드나 코덱스가 있는 PC에서 한 번 실행하면 연결됩니다.</p>
          <ul>
            <li>클로드나 코덱스에게 말로 백업을 시킬 수 있습니다.</li>
            <li>백업을 새로 추가하고 설정하고, 시작하거나 취소하고, 상태와 기록을 볼 수 있습니다.</li>
            <li>삭제하는 일, 비밀번호와 클라우드 연결, 회원은 이 화면에서만 할 수 있습니다.</li>
          </ul>
        </div>
        <form onSubmit={add}>
          <label>이름<input name="name" maxLength={40} required autoComplete="off" defaultValue="Claude" /></label>
          <label>할 수 있는 일
            <select name="level">
              {may("edit") && <option value="edit">{LEVELS.edit}</option>}
              <option value="view">{LEVELS.view}</option>
            </select>
          </label>
          <div className={styles.actions}><button disabled={busy}>열쇠 만들기</button></div>
        </form>
        {said && <p className={styles.failed} role="alert">{said}</p>}
      </div>
      {made && (
        <div className={styles.group} role="status">
          <h3>새 열쇠</h3>
          <p className={styles.soft}>지금 한 번만 보입니다. 비밀번호처럼 다루고, 쓰는 프로그램에 맞는 것을 복사하세요.</p>
          <b>클로드: 명령 창에서 실행</b>
          <Command text={`claude mcp add --transport http backup-dashboard ${url} --header "Authorization: Bearer ${made}"`} />
          <b>코덱스: 설정 파일(config.toml)에 넣기</b>
          <Command text={`[mcp_servers.backup-dashboard]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${made}" }`} />
        </div>
      )}
      <div className={styles.group}>
        <h3>내 열쇠</h3>
        {keys.length ? (
          <ul className={styles.members}>
            {keys.map((k) => (
              <li key={k.id}>
                <b>{k.name}</b><span className={styles.soft}>{LEVELS[k.level]}</span><time dateTime={k.at}>{time(k.at)}</time>
                <button type="button" className={styles.quiet} disabled={busy} onClick={() => (sure === k.id ? void run(() => ask(`/api/keys/${k.id}`, "DELETE")) : setSure(k.id))}>{sure === k.id ? "한 번 더 누르세요" : "지우기"}</button>
              </li>
            ))}
          </ul>
        ) : <p className={styles.soft}>아직 없습니다.</p>}
      </div>
    </>
  );
}
