import { useEffect, useState } from "react";
import type { CardCheck, Seen, SelfView } from "@/lib/self-types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { block } from "./explain";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import look from "./Self.module.css";

const MARK = { ok: "M5 12.5l4.5 4.5L19 7.5", note: "M12 7v6M12 16.800v.2", bad: "M7 7l10 10M17 7 7 17" } as const;
export const SeenRows = ({ seen }: { seen: Seen[] }) => <ul className={look.seen}>{seen.map((s, i) => <li key={i} data-state={s.state}>
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={MARK[s.state]} /></svg>
  <span>{s.what}</span><span data-keep title={s.at}>{s.at}</span><b>{s.text}</b>
</li>)}</ul>;

const asked = (only?: string) => Promise.all([ask<{ cards: CardCheck[] }>("/api/self/check", "POST", only ? { ids: [only] } : {}), ask<SelfView>("/api/self")]);

// Cards that came out of a file: whether their folders and stores are on this PC, and the button that switches them on. only: that one card.
export default function ReturnedCheck({ only, onClose }: { only?: string; onClose: () => void }) {
  const [cards, setCards] = useState<CardCheck[]>(), [from, setFrom] = useState<NonNullable<SelfView["restored"]>>(), [off, setOff] = useState(false), [busy, setBusy] = useState(true), [said, setSaid] = useState<{ text: string; good: boolean }>();
  const fail = (e: Error) => { setSaid({ text: e.message, good: false }); setBusy(false); };
  const take = ([{ cards }, view]: Awaited<ReturnType<typeof asked>>) => { setCards(cards); setFrom(view.restored); setBusy(false); return cards; };
  useEffect(() => {
    let left = false;
    asked(only).then((its) => { if (!left) take(its); }, (e: Error) => { if (!left) fail(e); });
    return () => { left = true; };
  }, [only]);
  const again = () => { setBusy(true); setSaid(undefined); void asked(only).then(take, fail); };
  async function ready() {
    setBusy(true);
    setSaid(undefined);
    try {
      const { on } = await ask<{ on: number }>("/api/self/ready", "POST", { ...(only && { ids: [only] }), off });
      if (!take(await asked(only)).length) return onClose();
      setSaid({ text: `카드 ${on}개 켜짐`, good: true });
    } catch (e) { fail(e as Error); }
  }
  const good = cards?.filter((c) => c.good).length ?? 0, asks = !!from?.other;
  return (
    <Popup broad title="되살린 카드 확인" sign="check" onClose={onClose}>
      {!cards ? !said && <p className={styles.soft} role="status">이 PC의 폴더와 저장소 확인 중</p>
        : !cards.length ? <p className={styles.ok} role="status">확인할 카드 없음</p>
        : <ul className={look.cards}>{cards.map((card) => <li key={card.id} data-kind={card.type} data-open>
          <div className={look.head}><Icon type={card.type} /><b data-keep>{card.name}</b><span data-state={card.good ? "ok" : "bad"}>{card.good ? "켤 수 있음" : "설정에서 고친 뒤 가능"}</span></div>
          <SeenRows seen={card.seen} />
        </li>)}</ul>}
      {!!cards?.length && asks && <label className={look.off} data-on={off || undefined}><input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} /><span><b data-keep>{from!.from.name}</b><span>예전 PC의 대시보드를 껐음</span><small>두 PC가 함께 돌면 같은 저장소의 백업을 서로 지울 수 있음</small></span></label>}
      <div className={look.foot}>
        <p className={said?.good ? styles.ok : styles.failed} role="status">{said?.text ?? "\u00a0"}</p>
        <button type="button" {...block(busy && "확인 중", true)} onClick={again}>다시 확인</button>
        {!!cards?.length && <button type="button" className={styles.primary} {...block(busy ? "확인 중" : !good ? "켤 수 있는 카드 없음" : asks && !off && "예전 PC의 대시보드를 껐는지 확인 필요", busy)} onClick={() => void ready()}><Sign of="power" />{only || !good ? "카드 켜기" : `카드 ${good}개 켜기`}</button>}
      </div>
    </Popup>
  );
}
