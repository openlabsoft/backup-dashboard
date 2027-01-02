import { useState } from "react";
import type { NotifyView } from "@/lib/types";
import styles from "./Backups.module.css";
import ConnectHelp from "./ConnectHelp";
import { Sign } from "./Icon";
import { may } from "./me";
import PhoneApp from "./PhoneApp";
import Popup from "./Popup";

// The button beside the other ones of the dashboard, for the app on a phone.
export default function AppLink({ notify }: { notify?: NotifyView }) {
  const [open, setOpen] = useState(false);
  if (!may("admin") || !notify) return null;
  return (
    <>
      <button type="button" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="phone" />모바일 앱 연결</button>
      {open && <Popup wide title="모바일 앱 연결" sign="phone" extra={<ConnectHelp />} onClose={() => setOpen(false)}><div className={styles.stack}><PhoneApp view={notify} /></div></Popup>}
    </>
  );
}
