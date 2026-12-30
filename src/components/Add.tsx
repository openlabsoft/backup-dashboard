import { block, explain } from "./explain";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { JobType, PcView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Icon, { Sign } from "./Icon";
import { ALSO, GROUPS, TYPE_NAME } from "./kinds";
import { at } from "./me";
import State from "./Online";
import look from "./Pcs.module.css";
import Popup from "./Popup";
import Bubble from "./Bubble";
import { tr } from "@/i18n";

const plain = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s/g, "");

// The PC and the kind can be chosen in either order. `first`: the only PC that is shown on the page. `opener`: opens it too, for the button in the line over the cards.
export default function Add({ pcs, first, opener, onPick }: { pcs: PcView[]; first: string | null; opener: Ref<() => void>; onPick: (type: JobType, pc: string) => void }) {
  const several = pcs.length > 1;
  const [pc, setPc] = useState<string | null>(null);
  const on = several ? pcs.find((p) => p.id === pc && p.online) : { id: "", name: "" };
  const anchor = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<JobType | null>(null);
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  // Which kinds are installed there. Known a moment after the window opens; nothing moves for it.
  const [there, setThere] = useState<Record<string, JobType[]>>({});
  const asked = useRef(new Set<string>());
  const id = open ? on?.id : undefined;
  useEffect(() => {
    if (id === undefined || asked.current.has(id)) return;
    asked.current.add(id);
    ask<{ types: JobType[] }>(at(id, "/api/check/present"), "POST").then(({ types }) => setThere((all) => ({ ...all, [id]: types })), () => asked.current.delete(id)); // one with an older version does not know
  }, [id]);
  const start = () => { asked.current.clear(); setPc(first); setPending(null); setWord(""); setOpen(true); };
  useImperativeHandle(opener, () => start);
  const finish = (type: JobType, id: string) => {
    setPc(id);
    setPending(null);
    setOpen(false);
    onPick(type, id);
  };
  const choices = (choose: (id: string) => void) => (
    <div>{pcs.map((p) => (
      <button key={p.id} type="button" className={look.half} aria-pressed={p === on} {...block(!p.online && "연결 끊김")} onClick={() => choose(p.id)}>
        <Sign of="pc" /><b title={p.name}>{p.name}</b>{!p.id && <small>(이 PC)</small>}<State online={p.online} />
      </button>
    ))}</div>
  );
  const wanted = plain(word);
  const groups = GROUPS.map(({ name, types }) => ({ name, types: types.filter((type) => !wanted || plain(`${TYPE_NAME[type]} ${ALSO[type]} ${name}`).includes(wanted)) })).filter(({ types }) => types.length);
  const search = <label className={look.seek}><input type="search" value={word} onChange={(e) => setWord(e.target.value)} placeholder="검색" aria-label="백업 종류 검색" /><Sign of="search" /></label>;
  const kinds = (
    <div className={look.kinds} data-list>
      {groups.map(({ name, types }) => (
        <section key={name} aria-label={name}>
          <h4>{name}</h4>
          <div>{types.map((type) => <button key={type} type="button" className={look.half} data-kind={type} aria-expanded={several && pc === null ? pending === type : undefined} aria-haspopup={several && pc === null ? "dialog" : undefined} onClick={(e) => {
            if (on) return finish(type, on.id);
            if (pc === null) {
              anchor.current = e.currentTarget;
              return setPending(type);
            }
            explain(e.currentTarget, "연결 끊김");
          }}><Icon type={type} /><b>{TYPE_NAME[type]}</b>{on && there[on.id]?.includes(type) && <em>설치되어 있음</em>}</button>)}</div>
        </section>
      ))}
      {!groups.length && <p className={styles.soft}>검색 결과 없음</p>}
    </div>
  );

  return (
    <div className={styles.add}>
      <button className={styles.primary} aria-haspopup="dialog" onClick={start}>+ 백업 추가</button>
      {open && pending && (
        <Bubble frame={anchor} at="" confirm={tr("백업할 PC")} onClose={() => setPending(null)}>
          <div className={`${look.halves} ${look.single} ${look.choosePc}`}>
            <section>
              <h3><Sign of="pc" />백업할 PC<button type="button" aria-label="닫기" onClick={() => setPending(null)}><Sign of="close" /></button></h3>
              {choices((id) => finish(pending, id))}
            </section>
          </div>
        </Bubble>
      )}
      {open && (
        <Popup wide sized="backup-add-size" title="백업 추가" sign="add" onClose={() => setOpen(false)}>
          {several ? (
            <div className={`${look.halves} ${look.uneven} ${look.full}`}>
              <section aria-label="백업할 PC">
                <h3><i>1</i>백업할 PC</h3>
                {choices(setPc)}
              </section>
              <section aria-label="백업 종류">
                <h3><i>2</i>백업 종류{search}</h3>
                {kinds}
              </section>
            </div>
          ) : <div className={`${look.halves} ${look.single} ${look.full}`}><section aria-label="백업 종류"><h3>백업 종류{search}</h3>{kinds}</section></div>}
        </Popup>
      )}
    </div>
  );
}
