import { choose, language } from "@/i18n";
import { LANGUAGES } from "@/i18n/languages";
import styles from "./Backups.module.css";

export default function Language() {
  return (
    <div className={styles.group}>
      <label>언어
        <select value={language} onChange={(e) => choose(e.target.value)}>
          {LANGUAGES.map(([id, name]) => <option key={id} value={id} lang={id}>{name}</option>)}
        </select>
      </label>
    </div>
  );
}
