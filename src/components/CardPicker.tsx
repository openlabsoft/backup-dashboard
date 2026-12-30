import { explain } from "./explain";
import styles from "./CardPicker.module.css";

type Choice = { id: string; name: string; pc?: string; pcName?: string; reason?: string };
type Props = { cards: Choice[]; value: string; empty?: string; className?: string; onPick: (id: string) => void };

// Keep the native menu and keyboard controls. The closed field also shows the group.
export default function CardPicker({ cards, value, empty, className = "", onPick }: Props) {
  const current = cards.find((card) => card.id === value);
  const name = current?.name ?? empty ?? "";
  const pc = current?.pcName;
  const title = pc ? `${name} [${pc}]` : name;
  const groups = Map.groupBy(cards, (card) => card.pcName ? card.pc ?? "" : "");
  const option = (card: Choice) => (
    <option key={card.id} value={card.id}>
      {card.reason ? `${card.name} (${card.reason})` : card.name}
    </option>
  );
  return (
    <span className={`${styles.field} ${className}`}>
      {/* Stack invisible labels in the same grid cell so changing the selection never moves the next row. */}
      {cards.map((card) => card.pcName && <span key={card.id} aria-hidden="true" className={styles.measure} data-card={card.name} data-pc={`[${card.pcName}]`} />)}
      <span className={styles.caption} aria-hidden="true">
        <bdi>{name}</bdi>
        {pc && <span className={styles.pc}><bdi>{`[${pc}]`}</bdi></span>}
      </span>
      <select aria-label="백업 카드" title={title} value={value} onChange={(e) => { const next = e.target.value, why = cards.find((c) => c.id === next)?.reason; if (why) explain(e.currentTarget, why); else onPick(next); }}>
        {empty !== undefined && <option value="">{empty}</option>}
        {[...groups].map(([id, list]) => list[0].pcName
          ? <optgroup key={id} label={list[0].pcName}>{list.map(option)}</optgroup>
          : list.map(option))}
      </select>
    </span>
  );
}
