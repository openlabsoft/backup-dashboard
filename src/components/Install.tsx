import { useState } from "react";
import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import InstallGuide from "./InstallGuide";
import Popup from "./Popup";

export const InstallPopup = ({ onClose }: { onClose: () => void }) => <Popup broad title="대시보드 설치" sign="bring" onClose={onClose}><InstallGuide /></Popup>;

// The button beside the other ones of the dashboard, for a dashboard on another PC.
export default function Install() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="bring" />대시보드 설치</button>
      {open && <InstallPopup onClose={() => setOpen(false)} />}
    </>
  );
}
