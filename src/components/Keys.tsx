import { useState } from "react";
import { createPortal } from "react-dom";
import type { S3 } from "@/lib/types";
import { CLOUDS } from "@/lib/steps";
import styles from "./Backups.module.css";
import Look from "./Look";
import { googlePictures, lostPictures, type Picture, PICTURES } from "./pictures";
import { BUCKETS, GOOGLE } from "./places";
import Popup from "./Popup";
import { HowTo } from "./WebLink";

const Steps = ({ steps, pictures }: { steps: string[]; pictures: Record<number, Picture> }) => <ol className={styles.steps}>{steps.map((step, i) => <li key={step}>{step}{pictures[i] && <Look of={pictures[i]} />}</li>)}</ol>;

// A connection that Google ends after seven days: the one picture that helps, and the way there.
function Forever() {
  return (
    <>
      <p className={styles.guide}><span>{GOOGLE.week}</span><a href={GOOGLE.start} target="_blank" rel="noopener noreferrer">7일 끊김 없애러 가기</a></p>
      <Look of={googlePictures()[1]} />
      {GOOGLE.forever.map((line) => <p key={line}>{line}</p>)}
    </>
  );
}
const daysLeft = (ends: string) => Math.max(0, Math.ceil((Date.parse(ends) - Date.now()) / 86_400_000));
// long: in the settings, where there is room to say what a press does.
export function Ends({ ends, className, long }: { ends: string; className?: string; long?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>{`구글 드라이브 연결 ${daysLeft(ends)}일 뒤 끊김`}{long && <b>해결하러 가기</b>}</button>
      {open && createPortal(<Popup title="7일마다 끊기는 구글 연결" sign="help" onClose={() => setOpen(false)}><Forever /></Popup>, document.querySelector(`.${styles.main}`) ?? document.body)}
    </>
  );
}

// Tells step by step, with pictures, where the keys of a cloud come from, with the way there. Without a `kind` it is Google Drive. `secret`: asked for at the second field.
export default function Keys({ kind, secret }: { kind?: S3["kind"]; secret?: boolean }) {
  const [open, setOpen] = useState(false);
  const { access, secret: hidden, get, url, guide } = kind ? BUCKETS[kind] : { ...GOOGLE, url: GOOGLE.start };
  const name = kind ? CLOUDS[kind] : "구글 드라이브 API";
  const of = (secret && hidden) || access;
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={`${of} 받는 방법`} onClick={() => setOpen(true)}>받는 방법</button>
      {open && (
        <Popup title={<>{name}: {of} 받는 방법</>} sign="help" onClose={() => setOpen(false)}>
          <HowTo of={name} url={guide} at={url} />
          <Steps steps={get} pictures={kind ? PICTURES[kind] : googlePictures()} />
          {!kind && <>
            <h3>보안 비밀을 잃어버렸을 때</h3>
            <p className={styles.guide}><a href={GOOGLE.url} target="_blank" rel="noopener noreferrer">클라이언트 화면 열기</a></p>
            <Steps steps={GOOGLE.lost} pictures={lostPictures()} />
            <h3>7일마다 연결이 끊길 때</h3>
            <Forever />
          </>}
        </Popup>
      )}
    </>
  );
}
