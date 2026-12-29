import { useState } from "react";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import look from "./Pcs.module.css";
import Popup from "./Popup";

// Opens the dashboard of another PC in a new tab, or says what is in the way.
export default function OpenPc({ id, name, brief }: { id: string; name: string; brief?: boolean }) {
  const [said, setSaid] = useState("");
  async function open() {
    const page = window.open("", "_blank"); // opened before waiting, or the browser blocks it
    try {
      const { url } = await ask<{ url: string }>(`/api/pcs/${id}/page`);
      if (!page) throw new Error("새 창 차단됨. 브라우저에서 이 페이지의 팝업 허용 필요");
      page.opener = null;
      page.location.replace(url);
    } catch (e) {
      page?.close();
      setSaid((e as Error).message);
    }
  }
  return (
    <>
      <button type="button" className={brief ? `${look.open} ${look.small}` : look.open} title="대시보드 열기" aria-label="대시보드 열기" onClick={open}><Sign of="open" /><span>대시보드 열기</span></button>
      {said && <Popup title={name} sign="pc" onClose={() => setSaid("")}><p className={styles.failed} role="status">{said}</p></Popup>}
    </>
  );
}
