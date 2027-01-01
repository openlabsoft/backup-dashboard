import { OURS } from "@/lib/virtual-id";
import { pollAfter } from "./poll";
import { useContext, useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { cloudName } from "@/lib/steps";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { copy } from "./copy";
import type { Begin } from "./GoogleDrive";
import { Keep } from "./keep";
import { travel } from "./travel";
import { beside, placeOf } from "./values";
import own from "./SignAt.module.css";

const ASK = 5000; // ms: how often it looks whether the person is through

// Connects OneDrive or Dropbox. OneDrive: a code from here is typed there. Dropbox: a code from there is typed here.
export default function SignAt({ job, kind, connection, beginRef }: { job: Job; kind: "onedrive" | "dropbox"; connection?: Drive["connection"]; beginRef: Begin }) {
  const name = cloudName({ s3: { kind } });
  const keep = useContext(Keep);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ url: string; code?: string } | null>(null);
  const [typed, setTyped] = useState("");
  const [said, setSaid] = useState("");
  const [done, setDone] = useState(false);
  const saved = job.drive?.s3?.kind === kind ? job.drive.s3 : undefined;
  const state = done ? "ok" : saved ? connection ?? "none" : "none";

  const tell = (text: string) => { setSaid(text); return text; };
  async function begin() {
    if (job.id.startsWith("depot-" + OURS)) return tell("가상 PC에서는 안 됨");
    const now = beside(box.current!, "s3AccessKey").value.trim();
    if (!now) return tell(kind === "onedrive" ? "앱 ID 필요" : "앱 키 필요");
    setSaid("");
    setDone(false);
    try {
      if (now !== saved?.accessKey) await keep();
      setAt(await ask<{ url: string; code?: string }>(`/api/jobs/${job.id}/signin`, "POST", { place: placeOf(box.current!) }));
      return `${name} 로그인 대기 중`;
    } catch (e) {
      return tell((e as Error).message);
    }
  }
  // Asked for from a field further down: the rest is to be done here.
  useEffect(() => { beginRef.current = () => { travel(box.current!); return begin(); }; });
  async function finish(code: string) {
    try {
      const { done } = await ask<{ done: boolean }>(`/api/jobs/${job.id}/signed`, "POST", { code, place: placeOf(box.current!) });
      if (done) { setAt(null); setDone(true); setSaid(""); }
    } catch (e) {
      setSaid((e as Error).message);
      if (kind === "onedrive") setAt(null);
    }
  }
  const latest = useRef(finish);
  useEffect(() => { latest.current = finish; });
  const waits = !!at?.code;
  useEffect(() => {
    if (!waits) return;
    const stop = pollAfter(() => latest.current(""), ASK, true);
    return stop;
  }, [waits]);

  return (
    <div ref={box}>
      {at && (
        <ol className={own.way}>
          {at.code && <li>코드 <b>{at.code}</b> <button type="button" onClick={async () => setSaid((await copy(at.code!)) ? "코드 복사 완료" : "복사 실패")}>코드 복사</button></li>}
          <li><a href={at.url} target="_blank" rel="noopener noreferrer">{name} 로그인 화면 열기</a>{at.code ? "에서 코드 입력, 로그인, 허용을 마치면 여기는 자동 연결" : "에서 로그인하고 허용"}</li>
          {!at.code && <li>드롭박스에 나온 코드 <input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); finish(typed); } }} autoComplete="off" spellCheck={false} aria-label="드롭박스가 보여 준 코드" /> <button type="button" onClick={() => finish(typed)}>확인</button></li>}
        </ol>
      )}
      <div className={styles.connect} data-off={state !== "ok" || undefined}>
        <p className={state === "ok" ? styles.ok : state === "expired" ? styles.failed : styles.off}>{state === "ok" ? "연결됨" : state === "expired" ? "다시 연결 필요" : "연결 안 됨"}</p>
        <button type="button" onClick={begin}>{`${name} 연결`}</button>
        {said && <p className={styles.example} role="status">{said}</p>}
      </div>
    </div>
  );
}
