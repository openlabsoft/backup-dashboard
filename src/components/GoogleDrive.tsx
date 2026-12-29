import { useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import Keys from "./Keys";
import { GOOGLE } from "./places";
import { Source } from "./WebLink";

const STATE = {
  none: { text: "연결 안 됨", tone: styles.off },
  ok: { text: "연결됨", tone: styles.ok },
  expired: { text: "다시 연결 필요", tone: styles.failed },
};

const MY_DRIVE = "https://drive.google.com/drive/my-drive";

// `saved`: what this backup has; `lent`: another card has a client already, which this one can use too.
type Props = { job: Job; saved?: Drive; lent?: Drive | false; connection?: Drive["connection"] };

// The button that connects, right under the choice of the place.
export function Connect({ job, saved, lent, connection }: Props) {
  const near = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState({ text: "", at: connection });
  const setNote = (text: string) => setSaid({ text, at: connection });
  const note = said.at === connection ? said.text : ""; // out of date once the connection changes

  async function connect() {
    const value = (name: string) => near.current!.closest("[data-page]")!.querySelector<HTMLInputElement>(`[name=${name}]`)!.value.trim();
    if (!saved || value("clientId") !== saved.clientId || value("clientSecret")) return setNote("저장한 뒤 설정을 다시 열면 연결 가능");
    setNote("");
    const page = window.open("", "_blank"); // opened before waiting, or the browser blocks it
    try {
      const { url } = await ask<{ url: string }>(`/api/jobs/${job.id}/connect`, "POST");
      if (page) {
        page.opener = null;
        page.location.replace(url);
        setNote("새 창에서 구글 로그인과 허용 대기 중");
      } else setNote("새 창 차단됨. 브라우저에서 이 페이지의 팝업 허용 필요");
    } catch (e) {
      page?.close();
      setNote((e as Error).message);
    }
  }

  return (
    <div ref={near} className={styles.connect}>
      <button type="button" onClick={connect}>구글 드라이브 연결</button>
      {lent && lent.connection === "ok" && connection !== "ok" ? <p className={styles.ok}>저장하면 다른 백업의 연결을 같이 씀</p> : <p className={STATE[connection ?? "none"].tone}>{STATE[connection ?? "none"].text}</p>}
      {note && <p className={styles.example} role="status">{note}</p>}
    </div>
  );
}

// Its fields. They stay in the page, hidden, while another place is chosen, so that nothing typed is lost.
export default function GoogleDrive({ job, saved, lent, connection, hidden }: Props & { hidden: boolean }) {
  const [edits, setEdits] = useState(0); // of the client ID and secret, which are tested as a pair
  return (
    <div className={styles.fields} hidden={hidden}>
      <div className={styles.pair}>
        <CheckField text="클라이언트 ID" example="예: 숫자-글자.apps.googleusercontent.com" name="clientId" defaultValue={saved?.clientId || (lent ? lent.clientId : undefined)} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Keys /><Source url={GOOGLE.url} of="클라이언트 ID" word="구글 클라우드 열기" /></CheckField>
        <CheckField text="클라이언트 보안 비밀" example={saved?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : lent ? "다른 백업에 저장된 것을 같이 씀. 비워 두면 됨" : "저장한 뒤에는 다시 보이지 않음"} name="clientSecret" placeholder={saved?.hasSecret || lent ? "•".repeat(35) : undefined} className={styles.secret} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Source url={GOOGLE.url} of="클라이언트 보안 비밀" word="구글 클라우드 열기" /></CheckField>
      </div>
      <CheckField text="구글 드라이브 저장 폴더 주소" example="예: https://drive.google.com/drive/folders/글자" name="driveFolder" defaultValue={saved?.folder.startsWith("https://") ? saved.folder : undefined} use="drive" job={job.id} stamp={connection} autoComplete="off" spellCheck={false}><Source url={MY_DRIVE} of="구글 드라이브 저장 폴더 주소" word="구글 드라이브 열기" onClick={(e) => { const typed = e.currentTarget.closest("[data-page]")!.querySelector<HTMLInputElement>("[name=driveFolder]")!.value.trim(); e.currentTarget.href = typed.startsWith("https://drive.google.com/") ? typed : MY_DRIVE; }} /></CheckField>
    </div>
  );
}
