import { explain } from "./explain";
import styles from "./CardPicker.module.css";

type Choice = { id: string; name: string; pc?: string; pcName?: string; reason?: string };
type Props = { quiet?: boolean; cards: Choice[]; value: string; empty?: string; className?: string; onPick: (id: string) => void };

// Keep the native menu and keyboard controls. The closed field also shows the group.
export default function CardPicker({ quiet, cards, value, empty, className = "", onPick }: Props) {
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
      <span className={styles.caption} aria-hidden="true">
        <bdi>{name}</bdi>
        {pc && <span className={styles.pc}><bdi>{`[${pc}]`}</bdi></span>}
      </span>
      <select aria-label="백업 카드" title={quiet ? undefined : title} value={value} onChange={(e) => {
        const next = e.target.value, why = cards.find((c) => c.id === next)?.reason;
        if (!why) onPick(next);
        else if (!quiet) explain(e.currentTarget, why);
      }}>
        {empty !== undefined && <option value="">{empty}</option>}
        {[...groups].map(([id, list]) => list[0].pcName
          ? <optgroup key={id} label={list[0].pcName}><legend>{list[0].pcName}</legend>{list.map(option)}</optgroup>
          : list.map(option))}
      </select>
    </span>
  );
}
