import { missing, block } from "./explain";
import { useRef, useState } from "react";
import { FIRST_PLACE } from "@/lib/places";
import type { Drive } from "@/lib/types";
import styles from "./Backups.module.css";
import look from "./Renew.module.css";
import Look from "./Look";
import { googlePictures } from "./pictures";
import { GOOGLE } from "./places";
import { signInWith } from "./sign-in";

const STEPS = ["새로 만들기", "ID와 보안 비밀", "Drive API", "연결"];
const ID = /^(\d+)-[\w-]+\.apps\.googleusercontent\.com$/;

// From a connection that Google ends every seven days to one that stays, from beginning to end: four steps, and nothing has to be done elsewhere in the dashboard.
export default function Renew({ job, place = FIRST_PLACE, drive, onDone }: { job: string; place?: string; drive?: Drive; onDone: () => void }) {
  const [at, setAt] = useState(0);
  const [id, setId] = useState(""), [secret, setSecret] = useState("");
  const [old] = useState(drive?.clientId);
  const [said, setSaid] = useState("");
  const pictures = googlePictures();
  const number = ID.exec(id.trim())?.[1]; // the project it belongs to
  const [opened] = useState(Date.now);
  const sevenDays = drive?.connection === "ok" && drive.joined && drive.ends && Date.parse(drive.ends) > opened && Math.round((Date.parse(drive.ends) - Date.parse(drive.joined)) / 60_000) === 7 * 24 * 60;
  const wrong = !id.trim() ? "" : !number ? "클라이언트 ID는 .apps.googleusercontent.com 으로 끝나는 값" : sevenDays && id.trim() === drive.clientId ? "7일마다 끊기는 지금 ID와 같은 값" : "";
  const ready = !!number && !wrong && !!secret.trim();
  const done = !!drive && drive.clientId !== old && drive.connection === "ok";
  const key = useRef<HTMLInputElement>(null), password = useRef<HTMLInputElement>(null);
  const go = (step: number) => {
    if (step > 1 && !ready && !done) {
      setAt(1);
      requestAnimationFrame(() => {
        if (wrong) key.current?.focus();
        else missing(!number ? key.current : password.current);
      });
    } else setAt(Math.min(3, Math.max(0, step)));
  };
  const connect = () => { setSaid(""); signInWith(job, place, id.trim(), secret.trim()).then(setSaid); };
  return (
    <div className={look.renew}>
      <ol className={look.steps}>{STEPS.map((name, i) => <li key={name}><button type="button" aria-current={i === at ? "step" : undefined} data-done={done || i < at || undefined} onClick={() => go(i)}><i>{i + 1}</i>{name}</button></li>)}</ol>
      <div className={look.step} key={at}>
        {at === 0 && <>
          <p className={look.lead}><span>표시된 1, 2, 3 순서. 만든 뒤 나오는 창은 그대로 두고 2단계</span><a href={GOOGLE.start} target="_blank" rel="noopener noreferrer">구글 클라우드에 해결하러 가기</a></p>
          <Look of={pictures[1]} />
        </>}
        {at === 1 && <>
          <p className={look.lead}><span>구글 창의 1번, 2번 복사 단추 &gt; 아래 1번, 2번 칸에 붙여넣기 &gt; 다음</span></p>
          <div className={look.both}><Look of={pictures[2]} /></div>
          <label><span><i>1</i>클라이언트 ID</span><input ref={key} value={id} onChange={(e) => setId(e.target.value)} spellCheck={false} autoComplete="off" /></label>
          <label><span><i>2</i>클라이언트 보안 비밀</span><input ref={password} value={secret} onChange={(e) => setSecret(e.target.value)} className={styles.secret} spellCheck={false} autoComplete="off" /></label>
          <p className={styles.failed}>{wrong || "\u00a0"}</p>
        </>}
        {at === 2 && <>
          <p className={look.lead}><span>사용 버튼 선택. 관리 버튼이 보이면 이미 켜진 상태</span><a href={`${GOOGLE.api}?project=${number ?? ""}`} target="_blank" rel="noopener noreferrer">Drive API 켜러 가기</a></p>
          <Look of={pictures[3]} />
        </>}
        {at === 3 && (done
          ? <p className={`${look.done} ${drive.ends ? styles.failed : styles.ok}`} role="status">{drive.ends ? "연결됐지만 7일마다 끊기는 상태. 1단계의 개인 모드로 만든 ID 필요" : "연결 완료. 이제 7일마다 끊기지 않음"}</p>
          : <>
            <p className={look.lead}><span>백업을 저장하는 구글 계정으로 로그인 &gt; 허용</span><button type="button" className={styles.primary} {...block(!ready && (wrong || "클라이언트 ID와 보안 비밀 필요"))} onClick={connect}>구글 드라이브 API 연결</button></p>
            <p className={styles.soft} role="status">{said || "\u00a0"}</p>
          </>)}
      </div>
      <footer className={look.foot}>
        <button type="button" onClick={() => go(at - 1)}>이전</button>
        {done && at === 3 ? <button type="button" className={styles.primary} onClick={onDone}>닫기</button> : <button type="button" className={styles.primary} onClick={() => go(at + 1)}>다음</button>}
      </footer>
    </div>
  );
}
