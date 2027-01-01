import { useEffect, useRef, useState } from "react";
import { tr } from "@/i18n";
import type { IssuePage } from "@/lib/issues";
import { ask } from "./ask";
import { timestamp } from "./format";
import Icon, { Sign } from "./Icon";
import head from "./Backups.module.css";
import log from "./Logs.module.css";
import styles from "./Issues.module.css";
import { nameOf } from "./kinds";
import PageNumbers from "./PageNumbers";
import { pollAfter } from "./poll";
import Popup from "./Popup";

export default function Issues() {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [choice, setChoice] = useState<IssuePage["kinds"]>();
  const kind = choice ? choice.join(",") || "none" : "";
  const [answer, setAnswer] = useState<IssuePage>();
  const visit = useRef(""); // another one each time it is opened: what is new to it stays marked for as long
  useEffect(() => {
    let gone = false, busy = false;
    async function refresh() {
      if (busy) return;
      busy = true;
      const next = await (open ? ask<IssuePage>("/api/files/issues", "POST", { page, kind, visit: visit.current }) : ask<IssuePage>("/api/files/issues?page=" + page + "&kind=" + encodeURIComponent(kind))).catch(() => null);
      busy = false;
      if (!gone && next) {
        setAnswer(next);
        setPage(next.page);
      }
    }
    const first = pollAfter(refresh, open ? 0 : 1000);
    const stop = pollAfter(refresh, open ? 5000 : 30000, true);
    return () => { gone = true; first(); stop(); };
  }, [open, page, kind]);
  function show() {
    visit.current = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, "0")).join("");
    setAnswer((was) => was && { ...was, fresh: 0 });
    setOpen(true);
  }
  const kinds = answer?.kinds ?? [];
  const selected = choice ? kinds.filter(k => choice.includes(k)) : kinds;
  const all = selected.length === kinds.length;
  function choose(next: IssuePage["kinds"]) {
    setChoice(next.length === kinds.length ? undefined : next);
    setPage(1);
  }
  const fresh = !open && !!answer?.fresh;
  return <>
    <button type="button" className={fresh ? head.newer : undefined} aria-haspopup="dialog" onClick={show}>
      <span className={styles.label}>
        <span aria-hidden="true"><Sign of="tell" />{tr("장애")} 00000</span>
        <span><Sign of="tell" /><span>{tr("장애")}{answer?.count ? " " + answer.count : ""}</span></span>
      </span>
      {fresh && <i data-today="yes" data-keep role="img" aria-label={tr("안 본 장애 있음")}>New</i>}
    </button>
    {open && <Popup wide title="장애" sign="tell" onClose={() => setOpen(false)}>
      {answer && <>
        <div className={`${log.band} ${log.kinds} ${styles.filter}`} role="group" aria-label={tr("장애")}>
          <label className={log.check}>
            <input type="checkbox" checked={all} onChange={() => choose(all ? [] : answer.kinds)} />전체
          </label>
          {answer.kinds.map((k) => <label key={k} className={log.check}>
            <input type="checkbox" checked={selected.includes(k)} onChange={(e) => choose(e.target.checked ? [...selected, k] : selected.filter(one => one !== k))} />{tr(k)}
          </label>)}
        </div>
        <div className={styles.list}>
          {answer.rows.map(({ name, names, type, pc, kind, place, reason, since, isNew }, index) => {
            const drive = names !== undefined && !place;
            const title = type ? nameOf({ name, type }) : tr(drive ? reason : name);
            const why = drive ? [tr(name), names].filter(Boolean).join(" ") : [place, tr(reason), names].filter(Boolean).join(": ");
            return <div key={index} className={styles.row} data-kind={type}>
              {type ? <Icon type={type} /> : <Sign of={kind === "디스크" ? "disk" : kind === "PC 연결 끊김" ? "pc" : "bell"} />}
              <b title={title}><i>{title}</i>{isNew && <small data-keep>New</small>}</b>
              <span title={pc}>{kind !== "PC 연결 끊김" && pc}</span>
              <span title={tr(kind)}>{tr(kind)}</span>
              <strong title={why}>{why}</strong>
              {since !== undefined && <time>{timestamp(new Date(since).toISOString())}</time>}
            </div>;
          })}
        </div>
        <div className={styles.pages}><PageNumbers page={answer.page} pages={answer.pages} onPage={setPage} /></div>
      </>}
    </Popup>}
  </>;
}
