import { useState } from "react";
import type { NotifyView } from "@/lib/types";
import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import Mcp from "./Mcp";
import { may } from "./me";
import Notify from "./Notify";
import Popup from "./Popup";

// Right under the title: that Claude and Codex can use the dashboard, and the short way to them and to the notices.
export default function Together({ notify, children }: { notify?: NotifyView; children?: React.ReactNode }) {
  const [open, setOpen] = useState<"mcp" | "notify" | null>(null);
  const close = () => setOpen(null);
  return (
    <div className={styles.together}>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen("mcp")}><Sign of="link" />MCP 연결</button>
      <div className={styles.end}>
      {may("admin") && notify && <button type="button" aria-haspopup="dialog" onClick={() => setOpen("notify")}><Sign of="bell" />알림 받기</button>}
      {children}
      </div>
      {open === "mcp" && <Popup title="클로드, 코덱스 연결" sign="link" onClose={close}><div className={styles.stack}><Mcp /></div></Popup>}
      {open === "notify" && notify && <Popup wide title="알림 받기" sign="bell" onClose={close}><div className={styles.stack}><Notify view={notify} /></div></Popup>}
    </div>
  );
}
