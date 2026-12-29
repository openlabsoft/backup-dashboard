import { useSyncExternalStore } from "react";
import styles from "./Backups.module.css";
import look from "./Themes.module.css";
import { THEMES, theme } from "./theme";

// A small card in the colours of a theme.
const Picture = ({ wears }: { wears: string }) => (
  <span className={look.picture} data-theme={wears} aria-hidden="true">
    <span className={look.panel}><i className={look.line} /><span className={look.steps}><i className={look.done} /><i className={look.now} /><i className={look.later} /></span></span>
  </span>
);

export default function Themes() {
  const chosen = useSyncExternalStore(theme.subscribe, theme.get);
  return (
    <>
      <p className={styles.soft}>누르면 바로 적용. 이 브라우저에만 저장</p>
      <div className={look.all} role="radiogroup" aria-label="테마">
        {THEMES.map((t) => (
          <label key={t.id} className={look.one}>
            <input type="radio" name="theme" checked={chosen === t.id} onChange={() => theme.set(t.id)} />
            <Picture wears={t.id} />
            <b>{t.name}{t.heavy && <em>무거움</em>}</b>
            <span className={styles.soft}>{t.about}</span>
          </label>
        ))}
      </div>
    </>
  );
}
