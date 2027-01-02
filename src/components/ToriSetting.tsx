import { Suspense } from "react";
import styles from "./Backups.module.css";
import look from "./ToriSetting.module.css";
import { employ, Portrait, useGardener } from "./gardener";

// Lets Tori the acorn fairy look after the page, or not. The picture is fetched only when it is looked at.
export default function ToriSetting({ shown }: { shown: boolean }) {
  const on = useGardener();
  return (
    <label className={look.card} data-on={on || undefined}>
      <span className={look.meadow} aria-hidden="true"><span className={look.portrait}>{shown && <Suspense><Portrait mood={on ? "party" : "sleep"} /></Suspense>}</span></span>
      <b>정원사 토리</b>
      <span className={styles.toggle}><input type="checkbox" role="switch" aria-label="정원사 토리" checked={on} onChange={(e) => employ(e.target.checked)} />{on ? "켜짐" : "꺼짐"}</span>
    </label>
  );
}
