import { useEffect, useRef, useState } from "react";
import { cloudName } from "@/lib/steps";
import type { DepotView, PcView } from "@/lib/types";
import { language } from "@/i18n";
import Arrow from "./Arrow";
import { ask } from "./ask";
import { Says } from "./Bubble";
import { aroundPc, copy, pathCopied } from "./copy";
import { kindOf, whereIs } from "./depots";
import Fold from "./Fold";
import { bytes } from "./format";
import { Sign } from "./Icon";
import Mark from "./Mark";
import { may, opens } from "./me";
import styles from "./Store.module.css";

const NONE = "\u00a0", STAYS = 2000, FADES = 300; // ms that something small is said, and until it is gone after that
type Said = { at: "go" | "copy"; text: string; took?: "pc" | "store"; away?: boolean }; // took: its address was copied, and `text` is whose it is

// The way to the folder of a store: opens it, and copies its address. What came of it is said over the button for a moment.
function Links({ pc, store }: { pc: PcView; store: DepotView }) {
  const [said, setSaid] = useState<Said | null>(null);
  const frame = useRef<HTMLSpanElement>(null), timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const { drive } = store, address = whereIs(store), web = !!drive && address.startsWith("https://");
  const still = () => { for (const one of timers.current) clearTimeout(one); };
  useEffect(() => still, []);
  const say = (what: Said) => {
    still();
    setSaid(what);
    timers.current = [setTimeout(() => setSaid({ ...what, away: true }), STAYS), setTimeout(() => setSaid(null), STAYS + FADES)];
  };
  const go = async () => {
    if (web) return void window.open(address, "_blank", "noopener,noreferrer");
    try { await ask(`/api/depots/${store.id}/open`, "POST", {}); } catch (e) { say({ at: "go", text: (e as Error).message }); }
  };
  const take = async () => {
    const good = await copy(address);
    say({ at: "copy", ...(!good ? { text: "주소를 복사하지 못함" } : { text: drive ? cloudName(drive) : pc.name || "이 PC", took: drive ? "store" : "pc" }) });
  };
  const [before, after] = aroundPc();
  return (
    <span ref={frame} className={styles.links}>
      {(web || (!drive && opens({ pc: pc.id }) && may("edit"))) && <button type="button" data-said={said?.at === "go" ? "yes" : undefined} aria-label={`${store.title} 바로가기`} onClick={() => void go()}>바로가기</button>}
      {address && <button type="button" data-said={said?.at === "copy" ? "yes" : undefined} aria-label={web ? `${store.title} 링크 복사` : `${store.title} 경로 복사`} onClick={() => void take()}>{web ? "링크 복사" : "경로 복사"}</button>}
      <span className={styles.told} role="status">{said && (said.took === "pc" ? pathCopied(said.text) : said.text)}</span>
      {said && <Says frame={frame} at="[data-said]" away={said.away}><span className={styles.said} data-took={said.took}>{said.took && <Sign of="check" />}{said.took === "pc" ? <span>{before}<b>{said.text}</b>{after}</span> : <b>{said.text}</b>}</span></Says>}
    </span>
  );
}

// One store with what lies in it. Folded, its title line still tells how much that is. `files`: undefined when it cannot be read. `drop`: how it takes the egg that is dragged now.
export default function Store({ id, pc, store, several, files, size, drop, folded, open, onTurn, children }: { id: string; pc: PcView; store: DepotView; several: boolean; files?: number; size: number; drop?: string; folded: boolean; open: boolean; onTurn: () => void; children: React.ReactNode }) {
  const { room, drive, title } = store, address = drive ? kindOf(store) : whereIs(store), known = files !== undefined;
  // One without files opens and closes too, and says so itself: open at first like the others, but not while it is still being looked through. Its files leave it as it was.
  const [turned, setTurned] = useState<boolean | null>(null), shown = files || folded ? open : turned ?? (known || !pc.online || !!store.lacks);
  if (folded && turned !== null) setTurned(null);
  else if (!folded && files && turned !== open) setTurned(open);
  return (
    <section className={styles.store} data-store={id} data-drop={drop} data-open={shown || undefined} aria-label={[title, several && pc.name].filter(Boolean).join(", ")}>
      <header>
        <Mark drive={drive} size={24} />
        <div>
          <h4>{title}{several && <i><Sign of="pc" />{pc.name || "이 PC"}</i>}</h4>
          <p>{address !== title && <span title={whereIs(store)}>{address}</span>}<Links pc={pc} store={store} /></p>
        </div>
        <dl>
          <div><dt>백업 파일</dt><dd>{known ? `${files.toLocaleString(language)}개` : "조회 불가"}</dd></div>
          <div><dt>용량</dt><dd>{known ? bytes(size) : NONE}</dd></div>
          <div><dt>남은 용량</dt><dd>{room?.total ? bytes(room.free!) : NONE}</dd></div>
        </dl>
        <Arrow open={shown} name={title} onTurn={files || folded ? onTurn : () => setTurned(!shown)} />
      </header>
      <Fold open={shown} lazy>{files ? children : <div className={styles.blank} />}</Fold>
    </section>
  );
}
