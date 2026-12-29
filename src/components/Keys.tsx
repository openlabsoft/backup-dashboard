import { useState } from "react";
import type { S3 } from "@/lib/types";
import { CLOUDS } from "@/lib/steps";
import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import { BUCKETS, GOOGLE } from "./places";
import Popup from "./Popup";

// Tells step by step where the keys of a cloud come from, with the way there. Without a `kind` it is Google Drive.
export default function Keys({ kind }: { kind?: S3["kind"] }) {
  const [open, setOpen] = useState(false);
  const { access, get, url, guide } = kind ? BUCKETS[kind] : GOOGLE;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>받는 방법</button>
      {open && (
        <Popup title={<>{kind ? CLOUDS[kind] : "구글 드라이브 API"}: {access} 받는 방법</>} sign="help" onClose={() => setOpen(false)}>
          <ol className={styles.steps}>{get.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className={styles.guide}>
            <a href={url} target="_blank" rel="noopener noreferrer"><Sign of="open" />열기</a> <a href={guide} target="_blank" rel="noopener noreferrer"><Sign of="open" />사용법 웹페이지 열기</a>
          </p>
        </Popup>
      )}
    </>
  );
}
