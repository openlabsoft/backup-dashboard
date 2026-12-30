import { useSyncExternalStore } from "react";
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
    <div className={look.all} role="radiogroup" aria-label="테마">
      {THEMES.map((t) => (
        <label key={t.id} className={look.one}>
          <input type="radio" name="theme" checked={chosen === t.id} onChange={() => theme.set(t.id)} />
          <Picture wears={t.id} />
          <b>{t.name}{t.heavy && <em>무거움</em>}</b>
        </label>
      ))}
    </div>
  );
}
