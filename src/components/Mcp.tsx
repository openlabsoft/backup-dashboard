import { buttonState } from "./explain";
import { useEffect, useRef, useState } from "react";
import type { KeyView } from "@/lib/types";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import Fold from "./Fold";
import PageNumbers from "./PageNumbers";
import { time } from "./format";
import { may } from "./me";
import { useOthers } from "./virtual-line";
import Steady from "./Steady";
import own from "./Mcp.module.css";
import { ask } from "./ask";
import { connection, type Tool } from "./mcp-command";

const PER_PAGE = 7;
const TOOLS = {
  Claude: { name: "클로드", paste: "클로드 코드 앱 채팅창에 붙여 넣기" },
  Codex: { name: "코덱스", paste: "코덱스 앱 채팅창에 붙여 넣기" },
};

// What was copied. When there is none any more it closes with the last one still in it.
function Result({ text, open }: { text?: string; open: boolean }) {
  const [last, setLast] = useState(text);
  if (text && text !== last) setLast(text);
  return <Fold open={open && !!text} lazy><div className={own.result}><pre data-keep dir="ltr">{text ?? last}</pre></div></Fold>;
}

// Connects Claude or Codex: one button that makes a key and copies all that is to be pasted there.
export default function Mcp() {
  const [keys, setKeys] = useState<KeyView[]>([]);
  const virtual = useOthers<KeyView>("keys");
  const [page, setPage] = useState(1);
  const connections = [...keys, ...virtual];
  const pages = Math.max(1, Math.ceil(connections.length / PER_PAGE));
  if (page > pages) setPage(pages);
  const [tool, setTool] = useState<Tool>("Claude");
  const [copied, setCopied] = useState<Tool>();
  const reset = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reset.current), []);
  const [made, setMade] = useState<Partial<Record<Tool, { text: string; id?: string }>>>({});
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
    setCopied(undefined);
    let setup = made[tool];
    if (!setup) {
      const answer = await ask<{ key: string; keys: KeyView[] }>("/api/keys", "POST", { name: tool, level: may("edit") ? "edit" : "view" });
      setKeys(answer.keys);
      const id = answer.keys.find((item) => item.name === tool && !keys.some((old) => old.id === item.id))?.id;
      setup = { text: connection(tool, answer.key), id };
      setMade((all) => ({ ...all, [tool]: setup }));
    }
    if (!button.isConnected) return;
    if (!(await copy(setup.text))) return setSaid("자동 복사 실패");
    if (!button.isConnected) return;
    window.clearTimeout(reset.current);
    setCopied(tool);
    reset.current = window.setTimeout(() => setCopied(undefined), 4000);
  });
  const cut = (id: string) => run(async () => {
    if (virtual.some((k) => k.id === id)) return void await ask(`/api/keys/${id}`, "DELETE"); // the rest come anew by themselves
    setKeys((await ask<{ keys: KeyView[] }>(`/api/keys/${id}`, "DELETE")).keys);
    const remaining = { ...made };
    for (const one of Object.keys(remaining) as Tool[]) {
      if (remaining[one]?.id === id) delete remaining[one];
    }
    setMade(remaining);
    if (!remaining[tool]) setCopied(undefined);
  });
  return (
    <>
      <div className={styles.group}>
        <div className={own.tools} role="group" aria-label="연결할 곳">
          {(Object.keys(TOOLS) as Tool[]).map((one) => <button key={one} type="button" aria-pressed={one === tool} onClick={() => { setTool(one); setCopied(undefined); setSaid(""); }}>{TOOLS[one].name}</button>)}
        </div>
        <div>
          <div className={own.way}>
            <button type="button" className={styles.primary} {...buttonState(busy && "진행 중", "busy")} onClick={(e) => void give(e.currentTarget)}>
              <Steady of={["MCP 연결 명령어 복사", "복사됨"]} now={copied === tool ? "복사됨" : "MCP 연결 명령어 복사"} />
            </button>
            {/* Its place is kept from the start, for the longer of the two. */}
            <div className={own.hint}>
              {(Object.keys(TOOLS) as Tool[]).map((one) => <div key={one} data-on={(one === tool && !!made[one]) || undefined}><span>{TOOLS[one].paste}</span> <span>(<span>웹은 안 됨</span>)</span></div>)}
            </div>
          </div>
          {(Object.keys(TOOLS) as Tool[]).map((one) => <Result key={one} text={made[one]?.text} open={one === tool} />)}
        </div>
        {said && <p className={styles.failed} role="status">{said}</p>}
      </div>
      {connections.length > 0 && (
        <div className={styles.group}>
          <h3>연결된 곳</h3>
          <ul className={pages > 1 ? `${styles.members} ${own.connections}` : styles.members} style={pages > 1 ? { gridTemplateRows: `repeat(${PER_PAGE}, 1fr)` } : undefined}>
            {connections.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((k) => (
              <li key={k.id}>
                <b>{k.name}</b><time dateTime={k.at}>{time(k.at)}</time>
                <button type="button" className={styles.quiet} {...buttonState(busy && "진행 중", "busy")} onClick={() => void cut(k.id)}>연결 끊기</button>
              </li>
            ))}
          </ul>
          <PageNumbers page={page} pages={pages} onPage={setPage} />
        </div>
      )}
    </>
  );
}
