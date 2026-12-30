import { useState } from "react";
import type { JobType } from "@/lib/types";
import CheckField from "./CheckField";
import { Choose } from "./Choose";
import { systemOf } from "./me";
import Popup from "./Popup";
import styles from "./Backups.module.css";

// The Windows service name, with a button that explains what that is.
export default function ServiceField({ value, of, example, job, type }: { value?: string; of: string; example: string; job: string; type: JobType }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CheckField name="service" text="서비스 이름" example={example} defaultValue={value} use="service">
        <Choose use="service" into="service" title="서비스 고르기" job={job} type={type} />
        <button type="button" aria-label="서비스 이름 자세히" aria-haspopup="dialog" onClick={() => setOpen(true)}>자세히</button>
      </CheckField>
      {open && (
        <Popup title="서비스 이름" sign="help" onClose={() => setOpen(false)}>
            <div className={styles.explain}>
              {systemOf() === "windows" ? <ol>
                <li>시작 메뉴 → 서비스</li>
                <li>{of} → 속성</li>
                <li>서비스 이름</li>
              </ol> : systemOf() === "mac" ? <p>ls /Library/LaunchDaemons ~/Library/LaunchAgents · .plist 제외</p> : <p>systemctl list-units --type=service · .service 제외</p>}
            </div>
        </Popup>
      )}
    </>
  );
}
