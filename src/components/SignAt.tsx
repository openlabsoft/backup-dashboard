import { useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { cloudName } from "@/lib/steps";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { copy } from "./copy";
import { beside, placeOf } from "./values";
import own from "./SignAt.module.css";

const ASK = 5000; // ms: how often it looks whether the person is through

// Connects OneDrive or Dropbox. OneDrive: a code from here is typed there. Dropbox: a code from there is typed here.
export default function SignAt({ job, kind, connection }: { job: Job; kind: "onedrive" | "dropbox"; connection?: Drive["connection"] }) {
  const name = cloudName({ s3: { kind } });
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ url: string; code?: string } | null>(null);
  const [typed, setTyped] = useState("");
  const [said, setSaid] = useState("");
  const [done, setDone] = useState(false);
  const saved = job.drive?.s3?.kind === kind ? job.drive.s3 : undefined;
  const state = done ? "ok" : saved ? connection ?? "none" : "none";

  async function begin() {
    const now = beside(box.current!, "s3AccessKey").value.trim();
    if (!saved?.accessKey || now !== saved.accessKey) return setSaid("저장한 뒤 설정을 다시 열면 연결 가능");
    setSaid("");
    setDone(false);
    try {
      setAt(await ask<{ url: string; code?: string }>(`/api/jobs/${job.id}/signin`, "POST", { place: placeOf(box.current!) }));
    } catch (e) {
      setSaid((e as Error).message);
    }
  }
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
    const timer = setInterval(() => latest.current(""), ASK);
    return () => clearInterval(timer);
  }, [waits]);

  return (
    <div ref={box}>
      {at && (
        <ol className={own.way}>
          {at.code && <li>코드 <b>{at.code}</b> <button type="button" onClick={async () => setSaid((await copy(at.code!)) ? "코드 복사 완료" : "복사 실패. 코드 직접 입력 필요")}>코드 복사</button></li>}
          <li><a href={at.url} target="_blank" rel="noopener noreferrer">{name} 로그인 화면 열기</a>{at.code ? "에서 코드 입력, 로그인, 허용을 마치면 여기는 자동 연결" : "에서 로그인하고 허용"}</li>
          {!at.code && <li>드롭박스에 나온 코드 <input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); finish(typed); } }} autoComplete="off" spellCheck={false} aria-label="드롭박스가 보여 준 코드" /> <button type="button" onClick={() => finish(typed)}>확인</button></li>}
        </ol>
      )}
      <div className={styles.connect}>
        <button type="button" onClick={begin}>{`${name} 연결`}</button>
        <p className={state === "ok" ? styles.ok : state === "expired" ? styles.failed : styles.off}>{state === "ok" ? "연결됨" : state === "expired" ? "다시 연결 필요" : "연결 안 됨"}</p>
        {said && <p className={styles.example} role="status">{said}</p>}
      </div>
    </div>
  );
}
