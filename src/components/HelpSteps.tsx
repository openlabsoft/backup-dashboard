import type { Walkthrough } from "./help-data";
import { Sign } from "./Icon";
import styles from "./HelpSteps.module.css";

// Static illustrations, with the same labels used for Help search.
export default function HelpSteps({ intro, steps }: Walkthrough) {
  return (
    <div className={styles.walkthrough}>
      <p>{intro}</p>
      <ol>
        {steps.map(({ title, picture }, i) => (
          <li key={i}>
            <h4><span>{i + 1}</span>{title}</h4>
            <div className={styles.picture}>
              {picture.map(([kind, text]) => (
                <span key={text} className={styles[kind]}>
                  {(kind === "tab" || kind === "pc") && <Sign of="pc" />}
                  {kind === "copy" && <Sign of="copy" />}
                  {kind === "paste" && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="8" y="2" width="8" height="5" rx="2" /><path d="M8 5H5v16h14V5h-3M9 12h6m-6 4h6" /></svg>}
                  {text}
                  {kind === "pc" && <Sign of="check" />}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
