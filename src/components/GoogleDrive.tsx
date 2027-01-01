import { OURS } from "@/lib/virtual-id";
import { useContext, useEffect, useRef, useState } from "react";
import { FIRST_PLACE, placesOf } from "@/lib/places";
import type { Drive, Job } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { Keep, Live } from "./keep";
import { Ends, GoogleKeys } from "./Keys";
import look from "./Lies.module.css";
import { Road } from "./Lies";
import { pathOfWay, useWay, wholeOf } from "./folder-names";
import Mark from "./Mark";
import { GOOGLE } from "./places";
import { signIn } from "./sign-in";
import Tip from "./Tip";
import { beside, placeOf } from "./values";
import { Source } from "./WebLink";

const STATE = {
  none: { text: "연결 안 됨", tone: styles.off },
  ok: { text: "연결됨", tone: styles.ok },
  expired: { text: "다시 연결 필요", tone: styles.failed },
};

const MY_DRIVE = "https://drive.google.com/drive/my-drive";

// `saved`: what this backup has; `lent`: another card has a client already, which this one can use too.
type Props = { place?: string; job: Job; saved?: Drive; lent?: Drive | false; connection?: Drive["connection"] };
export type Begin = { current: (() => Promise<string>) | null }; // connects, for whoever needs that first

// The button that connects, right under the choice of the place.
export function Connect({ job, place = FIRST_PLACE, saved, lent, connection, beginRef }: Props & { beginRef: Begin }) {
  const keep = useContext(Keep), live = useContext(Live);
  const near = useRef<HTMLDivElement>(null);
  // Out of date once it is connected, also when it was so before and is connected again.
  const stands = `${connection ?? "none"} ${saved?.joined ?? ""}`;
  const [said, setSaid] = useState({ text: "", at: stands });
  const setNote = (text: string) => { setSaid({ text, at: stands }); return text; };
  const note = said.at === stands ? said.text : "";

  async function connect() {
    if (job.id.startsWith("depot-" + OURS)) return setNote("가상 PC에서는 안 됨");
    const value = (name: string) => beside(near.current!, name).value.trim();
    const id = value("clientId"), secret = value("clientSecret");
    if (!id || (!secret && !(saved?.hasSecret && id === saved.clientId) && !(lent && id === lent.clientId))) return setNote("클라이언트 ID와 보안 비밀 필요");
    const borrows = !secret && lent && id === lent.clientId && lent.connection === "ok"; // connected already, once it is saved
    setNote("");
    if (borrows) return keep().then(() => setNote("다른 백업의 연결을 같이 씀"), (e: Error) => setNote(e.message));
    return setNote(await signIn(async () => {
      if (!saved || id !== saved.clientId || secret) await keep();
      return (await ask<{ url: string }>(`/api/jobs/${job.id}/connect`, "POST", { place: placeOf(near.current!) })).url;
    }));
  }

  // Another client took the place of the one in the fields, see Renew.tsx.
  const now = live && placesOf(live).find(({ id }) => id === place)?.drive?.clientId;
  const before = useRef(now);
  useEffect(() => {
    if (now && now !== before.current && near.current) Object.entries({ clientId: now, clientSecret: "" }).forEach(([name, value]) => { beside(near.current!, name).value = value; });
    before.current = now;
  }, [now]);

  useEffect(() => { beginRef.current = connect; });

  return (
    <div ref={near} className={`${styles.connect} ${styles.cloud}`} data-off={connection !== "ok" || undefined}>
      <button type="button" onClick={connect}>구글 드라이브 API 연결</button>
      <div className={styles.connectionState}>
        {live && <Ends job={live} place={place} className={styles.ends} />}
        <p className={STATE[connection ?? "none"].tone}>{STATE[connection ?? "none"].text}{connection !== "ok" && lent && lent.connection === "ok" && <small>기존 연결 사용 가능</small>}</p>
        {note && <p className={styles.example} role="status">{note}</p>}
      </div>
    </div>
  );
}

// Its fields. They stay in the page, hidden, while another place is chosen, so that nothing typed is lost.
export default function GoogleDrive({ job, saved, lent, connection, hidden, beginRef }: Props & { hidden: boolean; beginRef: Begin }) {
  const [edits, setEdits] = useState(0); // of the client ID and secret, which are tested as a pair
  const first = saved?.folder.startsWith("https://") ? saved.folder : "";
  const [typed, setTyped] = useState(first), [good, setGood] = useState<boolean | null>(null);
  const way = useWay(job.id, typed, saved), real = way && good !== false && pathOfWay(way); // where the address leads, once it is known to be right
  return (
    <div className={styles.fields} hidden={hidden}>
      <div className={styles.pair}>
        <CheckField text="클라이언트 ID" name="clientId" defaultValue={saved?.clientId || (lent ? lent.clientId : undefined)} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><GoogleKeys job={job} /><Source url={GOOGLE.url} of="클라이언트 ID" word={GOOGLE.open} /></CheckField>
        <CheckField text="클라이언트 보안 비밀" example={saved?.hasSecret ? "저장되어 있음" : lent ? "기존 연결 사용 가능" : ""} name="clientSecret" placeholder={saved?.hasSecret || lent ? "•".repeat(35) : undefined} className={styles.secret} use="client" job={job.id} stamp={`${edits} ${connection}`} onChange={() => setEdits(edits + 1)} autoComplete="off" spellCheck={false}><GoogleKeys job={job} secret /><Source url={GOOGLE.url} of="클라이언트 보안 비밀" word={GOOGLE.open} /></CheckField>
      </div>
      <div><CheckField text="구글 드라이브 저장 URL" name="driveFolder" defaultValue={first || undefined} onChange={(e) => setTyped(e.target.value.trim())} onTested={setGood} use="drive" job={job.id} stamp={connection} connect={connection === "ok" ? undefined : async () => (await beginRef.current?.()) ?? ""} autoComplete="off" spellCheck={false}><Source url={MY_DRIVE} of="구글 드라이브 저장 URL" word="구글 드라이브 열기" onClick={(e) => { const typed = beside(e.currentTarget, "driveFolder").value.trim(); e.currentTarget.href = typed.startsWith("https://drive.google.com/") ? typed : MY_DRIVE; }} /></CheckField>
        <div className={look.real} data-on={!!real || undefined} aria-live="polite">{real && <><Mark drive={{}} size={16} /><Tip head="구글 드라이브" sub={wholeOf(real)}><Road path={real} /></Tip></>}</div>
      </div>
    </div>
  );
}
