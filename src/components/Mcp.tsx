import { buttonState, explain } from "./explain";
import { useEffect, useRef, useState } from "react";
import type { KeyView } from "@/lib/types";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import { time } from "./format";
import { may } from "./me";
import Steady from "./Steady";
import own from "./Mcp.module.css";
import { ask } from "./ask";
import { connection, type Tool } from "./mcp-command";

const TOOLS = {
  Claude: { name: "클로드", paste: "클로드 코드 앱에 붙여 넣기" },
  Codex: { name: "코덱스", paste: "코덱스 앱에 붙여 넣기" },
};

// Connects Claude or Codex: one button that makes a key and copies all that is to be pasted there.
export default function Mcp() {
  const [keys, setKeys] = useState<KeyView[]>([]);
  const [tool, setTool] = useState<Tool>("Claude");
  const [copied, setCopied] = useState(false);
  const reset = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reset.current), []);
  const made = useRef<Partial<Record<Tool, { key: string; id?: string }>>>({});
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { ask<KeyView[]>("/api/keys").then(setKeys, (e: Error) => setSaid(e.message)); }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setSaid("");
    await work().catch((e: Error) => setSaid(e.message));
    setBusy(false);
  }
  const give = (button: HTMLButtonElement) => run(async () => {
    setCopied(false);
    let key = made.current[tool]?.key;
    if (!key) {
      const answer = await ask<{ key: string; keys: KeyView[] }>("/api/keys", "POST", { name: tool, level: may("edit") ? "edit" : "view" });
      key = answer.key;
      setKeys(answer.keys);
      made.current[tool] = { key, id: answer.keys.find((item) => item.name === tool && !keys.some((old) => old.id === item.id))?.id };
    }
    if (!button.isConnected) return;
    const setup = connection(tool, key);
    if (!(await copy(setup.text))) return setSaid("자동 복사 실패");
    setup.download();
    if (!button.isConnected) return;
    window.clearTimeout(reset.current);
    setCopied(true);
    reset.current = window.setTimeout(() => setCopied(false), 4000);
    explain(button, [TOOLS[tool].paste, "웹은 안 됨"].join("\n"), 4000);
  });
  const cut = (id: string) => run(async () => {
    setKeys((await ask<{ keys: KeyView[] }>(`/api/keys/${id}`, "DELETE")).keys);
    for (const one of Object.keys(made.current) as Tool[]) {
      if (made.current[one]?.id === id) delete made.current[one];
    }
  });
  return (
    <>
      <div className={styles.group}>
        <div className={own.tools} role="group" aria-label="연결할 곳">
          {(Object.keys(TOOLS) as Tool[]).map((one) => <button key={one} type="button" aria-pressed={one === tool} onClick={() => { setTool(one); setCopied(false); setSaid(""); }}>{TOOLS[one].name}</button>)}
        </div>
        <div className={own.way}>
          <button type="button" className={styles.primary} {...buttonState(busy && "진행 중", "busy")} onClick={(e) => void give(e.currentTarget)}>
            <Steady of={["MCP 연결 명령어 복사", "복사됨"]} now={copied ? "복사됨" : "MCP 연결 명령어 복사"} />
          </button>
        </div>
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
