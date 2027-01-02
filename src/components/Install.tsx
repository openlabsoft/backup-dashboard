import { useState } from "react";
import { Sign } from "./Icon";
import InstallGuide from "./InstallGuide";
import Popup from "./Popup";

export const InstallPopup = ({ onClose }: { onClose: () => void }) => <Popup broad title="대시보드 설치" sign="bring" onClose={onClose}><InstallGuide /></Popup>;

// The button beside the one for the newest version, for a dashboard on another PC.
export default function Install() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="bring" />대시보드 설치</button>
      {open && <InstallPopup onClose={() => setOpen(false)} />}
    </>
  );
}
