import { choose, language, own, picked } from "@/i18n";
import { LANGUAGES } from "@/i18n/languages";
import styles from "./Backups.module.css";

// Every language, and above them that of the operating system, whichever it is. `value`: none for that one.
export function Languages({ name, os, value, onPick }: { name: string; os: string; value: string | null; onPick: (id: string | null) => void }) {
  return (
    <label>{name}
      <select value={value ?? ""} onChange={(e) => onPick(e.target.value || null)}>
        <option value="">{`현재 OS 언어 (${LANGUAGES.find(([id]) => id === os)?.[1]})`}</option>
        {LANGUAGES.map(([id, its]) => <option key={id} value={id} lang={id}>{its}</option>)}
      </select>
    </label>
  );
}

export default function Language() {
  return <div className={styles.group}><Languages name="언어" os={own()} value={picked ? language : null} onPick={choose} /></div>;
}
