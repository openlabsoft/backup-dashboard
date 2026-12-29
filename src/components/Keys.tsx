import { useState } from "react";
import type { S3 } from "@/lib/types";
import { CLOUDS } from "@/lib/steps";
import styles from "./Backups.module.css";
import Look from "./Look";
import { googlePictures, lostPictures, type Picture, PICTURES } from "./pictures";
import { BUCKETS, GOOGLE } from "./places";
import Popup from "./Popup";
import { HowTo } from "./WebLink";

const Steps = ({ steps, pictures }: { steps: string[]; pictures: Record<number, Picture> }) => <ol className={styles.steps}>{steps.map((step, i) => <li key={step}>{step}{pictures[i] && <Look of={pictures[i]} />}</li>)}</ol>;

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
            <p>{GOOGLE.week}</p>
          </>}
        </Popup>
      )}
    </>
  );
}
