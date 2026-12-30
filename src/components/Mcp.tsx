import { buttonState } from "./explain";
import { useEffect, useState } from "react";
import type { KeyView } from "@/lib/types";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import { time } from "./format";
import { may } from "./me";
import own from "./Mcp.module.css";
import { ask } from "./ask";
import Steady from "./Steady";

// What people can say once it is connected.

const url = `${location.origin}/api/mcp`;
// Where it is put, and what: with a key of its own that is told only this once.
const TOOLS = {
  Claude: { name: "클로드", text: (key: string) => `claude mcp add --transport http backup-dashboard ${url} --header "Authorization: Bearer ${key}"` },
  Codex: { name: "코덱스", text: (key: string) => `[mcp_servers.backup-dashboard]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${key}" }` },
};
type Tool = keyof typeof TOOLS;

// Connects Claude or Codex: one button that makes a key and copies all that is to be pasted there.
export default function Mcp() {
  const [keys, setKeys] = useState<KeyView[]>([]);
  const [tool, setTool] = useState<Tool>("Claude");
  const [made, setMade] = useState<Partial<Record<Tool, string>>>({});
  const [said, setSaid] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { ask<KeyView[]>("/api/keys").then(setKeys, (e: Error) => setSaid(e.message)); }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setSaid("");
    await work().catch((e: Error) => setSaid(e.message));
    setBusy(false);
  }
  const give = () => run(async () => {
    let key = made[tool];
    if (!key) {
      const answer = await ask<{ key: string; keys: KeyView[] }>("/api/keys", "POST", { name: tool, level: may("edit") ? "edit" : "view" });
      key = answer.key;
      setKeys(answer.keys);
      setMade((all) => ({ ...all, [tool]: key }));
    }
    const copied = await copy(TOOLS[tool].text(key));
    setDone(copied);
    if (!copied) setSaid("자동 복사 실패");
  });
  const cut = (id: string) => run(async () => setKeys((await ask<{ keys: KeyView[] }>(`/api/keys/${id}`, "DELETE")).keys));
  const now = made[tool];
  return (
    <>
      <div className={styles.group}>
        <div className={own.tools} role="group" aria-label="연결할 곳">
          {(Object.keys(TOOLS) as Tool[]).map((one) => <button key={one} type="button" aria-pressed={one === tool} onClick={() => { setTool(one); setDone(false); setSaid(""); }}>{TOOLS[one].name}</button>)}
        </div>
        <div className={own.way}>
          <button type="button" className={styles.primary} {...buttonState(busy && "진행 중", "busy")} onClick={give}><Steady of={["연결 명령 복사", "복사됨"]} now={done ? "복사됨" : "연결 명령 복사"} /></button>
        </div>
        {now && <p className={own.text} data-keep>{TOOLS[tool].text(now)}</p>}
        {said && <p className={styles.failed} role="status">{said}</p>}
      </div>
      {keys.length > 0 && (
        <div className={styles.group}>
          <h3>연결된 곳</h3>
          <ul className={styles.members}>
            {keys.map((k) => (
              <li key={k.id}>
                <b>{k.name}</b><time dateTime={k.at}>{time(k.at)}</time>
                <button type="button" className={styles.quiet} {...buttonState(busy && "진행 중", "busy")} onClick={() => void cut(k.id)}>연결 끊기</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
