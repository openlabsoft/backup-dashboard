import { useContext, useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { Keep } from "./keep";
import Keys, { Ends } from "./Keys";
import { GOOGLE } from "./places";
import { beside, placeOf } from "./values";
import { Source } from "./WebLink";

const STATE = {
  none: { text: "연결 안 됨", tone: styles.off },
  ok: { text: "연결됨", tone: styles.ok },
  expired: { text: "다시 연결 필요", tone: styles.failed },
};

const MY_DRIVE = "https://drive.google.com/drive/my-drive";

// `saved`: what this backup has; `lent`: another card has a client already, which this one can use too.
type Props = { job: Job; saved?: Drive; lent?: Drive | false; connection?: Drive["connection"] };
export type Begin = { current: (() => Promise<string>) | null }; // connects, for whoever needs that first

// The button that connects, right under the choice of the place.
export function Connect({ job, saved, lent, connection, shared, beginRef }: Props & { shared: boolean; beginRef: Begin }) {
  const keep = useContext(Keep);
  const near = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState({ text: "", at: connection });
  const setNote = (text: string) => { setSaid({ text, at: connection }); return text; };
  const note = said.at === connection ? said.text : ""; // out of date once the connection changes

  async function connect() {
    const value = (name: string) => beside(near.current!, name).value.trim();
    const id = value("clientId"), secret = value("clientSecret");
    if (!id || (!secret && !(saved?.hasSecret && id === saved.clientId) && !(lent && id === lent.clientId))) return setNote("클라이언트 ID와 보안 비밀 필요");
    const borrows = !secret && lent && id === lent.clientId && lent.connection === "ok"; // connected already, once it is saved
    setNote("");
    if (borrows) return keep().then(() => setNote("다른 백업의 연결을 같이 씀"), (e: Error) => setNote(e.message));
    const page = window.open("", "_blank", `popup,width=560,height=820,left=${Math.max(0, screenX + (outerWidth - 560) / 2)},top=${Math.max(0, screenY + (outerHeight - 820) / 2)}`); // opened before waiting, or the browser blocks it
    try {
      if (!saved || id !== saved.clientId || secret) await keep();
      const { url } = await ask<{ url: string }>(`/api/jobs/${job.id}/connect`, "POST", { place: placeOf(near.current!) });
      if (page) {
        page.opener = null;
        page.location.replace(url);
        return setNote("새 창에서 구글 로그인과 허용 대기 중");
      }
      return setNote("새 창 차단됨. 브라우저에서 이 페이지의 팝업 허용 필요");
    } catch (e) {
      page?.close();
      return setNote((e as Error).message);
    }
  }

  useEffect(() => { beginRef.current = connect; });

  return (
    <div ref={near} className={styles.connect} data-off={connection !== "ok" || undefined}>
      <button type="button" onClick={connect}>구글 드라이브 연결</button>
      <p className={STATE[connection ?? "none"].tone}>{STATE[connection ?? "none"].text}{connection === "ok" ? shared && <small>다른 백업에서 한 연결을 같이 씀</small> : lent && lent.connection === "ok" && <small>다른 백업에서 한 연결 사용 가능. 로그인 생략</small>}</p>
      {connection === "ok" && saved?.ends && <Ends ends={saved.ends} className={styles.ends} />}
      {note && <p className={styles.example} role="status">{note}</p>}
    </div>
  );
}

// Its fields. They stay in the page, hidden, while another place is chosen, so that nothing typed is lost.
export default function GoogleDrive({ job, saved, lent, connection, hidden, beginRef }: Props & { hidden: boolean; beginRef: Begin }) {
  const [edits, setEdits] = useState(0); // of the client ID and secret, which are tested as a pair
  return (
    <div className={styles.fields} hidden={hidden}>
      <div className={styles.pair}>
        <CheckField text="클라이언트 ID" example="예: 숫자-글자.apps.googleusercontent.com" name="clientId" defaultValue={saved?.clientId || (lent ? lent.clientId : undefined)} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Keys /><Source url={GOOGLE.url} of="클라이언트 ID" word="구글 클라우드 열기" /></CheckField>
        <CheckField text="클라이언트 보안 비밀" example={saved?.hasSecret ? "저장되어 있음. 바꿀 때만 입력" : lent ? "다른 백업에 저장된 것을 같이 씀. 비워 두면 됨" : "저장한 뒤에는 다시 보이지 않음"} name="clientSecret" placeholder={saved?.hasSecret || lent ? "•".repeat(35) : undefined} className={styles.secret} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><Keys secret /><Source url={GOOGLE.url} of="클라이언트 보안 비밀" word="구글 클라우드 열기" /></CheckField>
      </div>
      <CheckField text="구글 드라이브 저장 폴더 주소" example="구글 드라이브에서 저장할 폴더를 연 뒤, 주소창의 주소 복사" name="driveFolder" defaultValue={saved?.folder.startsWith("https://") ? saved.folder : undefined} use="drive" job={job.id} stamp={connection} connect={connection === "ok" ? undefined : async () => (await beginRef.current?.()) ?? ""} autoComplete="off" spellCheck={false}><Source url={MY_DRIVE} of="구글 드라이브 저장 폴더 주소" word="구글 드라이브 열기" onClick={(e) => { const typed = beside(e.currentTarget, "driveFolder").value.trim(); e.currentTarget.href = typed.startsWith("https://drive.google.com/") ? typed : MY_DRIVE; }} /></CheckField>
    </div>
  );
}
