import { useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { cloudName } from "@/lib/steps";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import own from "./SignAt.module.css";

const ASK = 5000; // ms: how often it looks whether the person is through

async function post(url: string, body: object = {}) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = await r.json();
  if (!r.ok) throw new Error(answer.error);
  return answer;
}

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
    const now = box.current!.closest("form")!.querySelector<HTMLInputElement>("[name=s3AccessKey]")!.value.trim();
    if (!saved?.accessKey || now !== saved.accessKey) return setSaid("먼저 저장을 누른 뒤, 설정을 다시 열어 연결하세요.");
    setSaid("");
    setDone(false);
    try {
      setAt(await post(`/api/jobs/${job.id}/signin`));
    } catch (e) {
      setSaid((e as Error).message);
    }
  }
  async function finish(code: string) {
    try {
      const { done } = await post(`/api/jobs/${job.id}/signed`, { code });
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
          {at.code && <li>이 코드를 복사하세요. <b>{at.code}</b> <button type="button" onClick={async () => setSaid((await copy(at.code!)) ? "코드를 복사했습니다." : "복사하지 못했습니다. 코드를 직접 적으세요.")}>코드 복사</button></li>}
          <li><a href={at.url} target="_blank" rel="noopener noreferrer">{name} 로그인 화면 열기</a>{at.code ? "에서 코드를 넣고 로그인한 뒤 허용하세요. 그러면 여기는 저절로 연결됩니다." : "에서 로그인하고 허용하세요."}</li>
          {!at.code && <li>거기에 나온 코드를 여기에 붙여 넣으세요. <input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); finish(typed); } }} autoComplete="off" spellCheck={false} aria-label="드롭박스가 보여 준 코드" /> <button type="button" onClick={() => finish(typed)}>확인</button></li>}
        </ol>
      )}
      <div className={styles.connect}>
        <button type="button" onClick={begin}>연결하기</button>
        <p className={state === "ok" ? styles.ok : state === "expired" ? styles.failed : styles.off}>{state === "ok" ? "연결됨" : state === "expired" ? "다시 연결 필요" : "연결 안 됨"}</p>
        {said && <p className={styles.example} role="status">{said}</p>}
      </div>
    </div>
  );
}
