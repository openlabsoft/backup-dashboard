import { block } from "./explain";
import { useContext, useState } from "react";
import { createPortal } from "react-dom";
import { FIRST_PLACE, placesOf } from "@/lib/places";
import type { Job, JobView, S3 } from "@/lib/types";
import { CLOUDS } from "@/lib/steps";
import styles from "./Backups.module.css";
import Look from "./Look";
import { may } from "./me";
import { googlePictures, lostPictures, type Picture, PICTURES } from "./pictures";
import { BUCKETS, GOOGLE } from "./places";
import Popup from "./Popup";
import Renew, { Tabs } from "./Renew";
import look from "./Renew.module.css";
import { Live } from "./keep";
import { placeOf } from "./values";
import { HowTo } from "./WebLink";

// The way to the keys in tabs, as at Google Drive. A single one needs none. `tabs`: how many steps go into each.
type Way = { steps: string[]; pictures: Record<number, Picture>; tabs?: number[]; notes?: [number, string][]; onDone: () => void };
function Steps({ steps, pictures, tabs = steps.map(() => 1), notes = [], onDone }: Way) {
  const [at, setAt] = useState(0), last = tabs.length - 1;
  const all = tabs.map((many, i) => { const from = tabs.slice(0, i).reduce((n, one) => n + one, 0), its = steps.slice(from, from + many); return { its, seen: its.flatMap((_, n) => pictures[from + n] ?? []), told: notes.filter(([tab]) => tab === i) }; });
  const parts = all.map(({ its, seen, told }, i) => (
    <div key={i} className={look.step} data-on={i === at || undefined}>
      {its.map((step) => <p key={step} className={look.lead}><span>{step}</span></p>)}
      {seen.map((one, n) => <Look key={n} of={one} />)}
      {told.length > 0 && <div className={look.note}><b>참고</b><ul>{told.map(([, line]) => <li key={line}>{line}</li>)}</ul></div>}
    </div>
  ));
  if (!last) return <div className={look.guide}>{parts}</div>;
  return (
    <div className={look.guide}>
      <Tabs names={tabs.map(() => "")} at={at} onPick={setAt} />
      <div className={look.all}>{parts}</div>
      <footer className={look.foot}>
        <button type="button" onClick={() => setAt(Math.max(0, at - 1))}>이전</button>
        <button type="button" className={styles.primary} onClick={() => (at === last ? onDone() : setAt(at + 1))}>{at === last ? "닫기" : "다음"}</button>
      </footer>
    </div>
  );
}

const daysLeft = (ends: string) => Math.max(0, Math.ceil((Date.parse(ends) - Date.now()) / 86_400_000));
// That Google ends the connection of this backup, or of one of its places, and the way out of it. The window stays when that is done, to say so.
export function Ends({ job, place, className }: { job: Pick<JobView, "id" | "dest" | "drive" | "more">; place?: string; className?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const all = placesOf(job);
  const [next] = all.filter(({ id, drive, placeOff }) => !placeOff && (!place || id === place) && drive?.ends && drive.connection === "ok").sort((a, b) => Date.parse(a.drive!.ends!) - Date.parse(b.drive!.ends!));
  return (
    <>
      {next && <button type="button" className={className} aria-haspopup="dialog" {...block(!may("edit") && "권한 없음")} onClick={() => setOpen(next.id)}>{`구글 드라이브 API 연결 ${daysLeft(next.drive!.ends!)}일 뒤 끊김`}{may("edit") && <b>해결하러 가기</b>}</button>}
      {open && createPortal(<Popup title="구글 드라이브 API 7일 끊김 해결" sign="help" kept onClose={() => setOpen(null)}><Renew job={job.id} place={open} drive={all.find(({ id }) => id === open)?.drive} onDone={() => setOpen(null)} /></Popup>, document.querySelector(`.${styles.main}`) ?? document.body)}
    </>
  );
}

export function GoogleKeys({ job, secret }: { job: Job; secret?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const live = useContext(Live);
  const close = () => setOpen(null);
  const of = secret ? GOOGLE.secret : GOOGLE.access;
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={`${of} 받는 방법`} onClick={(e) => setOpen(placeOf(e.currentTarget) ?? FIRST_PLACE)}>받는 방법</button>
      {open && createPortal(
        <Popup title={<>구글 드라이브 API: {of} 받는 방법</>} sign="help" kept onClose={close}>
          <Renew job={job.id} place={open} drive={live ? placesOf(live).find(({ id }) => id === open)?.drive : job.drive} onDone={close} />
        </Popup>, document.querySelector(`.${styles.main}`) ?? document.body
      )}
    </>
  );
}

// Tells step by step, with pictures, where the keys of a cloud come from, with the way there. Without a `kind` it is Google Drive. `secret`: asked for at the second field.
export default function Keys({ kind, secret }: { kind?: S3["kind"]; secret?: boolean }) {
  const [open, setOpen] = useState(false);
  const { access, secret: hidden, get, url, guide, open: word, notes, tabs } = kind ? BUCKETS[kind] : { ...GOOGLE, url: GOOGLE.start };
  const name = kind ? CLOUDS[kind] : "구글 드라이브 API";
  const of = (secret && hidden) || access;
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={`${of} 받는 방법`} onClick={() => setOpen(true)}>받는 방법</button>
      {open && createPortal(
        <Popup title={<>{name}: {of} 받는 방법</>} sign="help" onClose={() => setOpen(false)}>
          <HowTo of={name} url={guide} at={url} word={word} />
          <Steps steps={get} pictures={kind ? PICTURES[kind] : googlePictures()} tabs={tabs} notes={notes} onDone={() => setOpen(false)} />
          {!kind && <>
            <h3>보안 비밀을 잃어버렸을 때</h3>
            <p className={styles.guide}><a href={GOOGLE.url} target="_blank" rel="noopener noreferrer">클라이언트 화면 열기</a></p>
            <Steps steps={GOOGLE.lost} pictures={lostPictures()} onDone={() => setOpen(false)} />
          </>}
        </Popup>, document.querySelector(`.${styles.main}`) ?? document.body
      )}
    </>
  );
}
