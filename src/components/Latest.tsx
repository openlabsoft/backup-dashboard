import { useEffect, useState } from "react";
import styles from "./Backups.module.css";
import { ask } from "./SignIn";

type Copies = { git: number; svn: number };

// Whether Git and SVN copies are brought up to date first. Only asked when the folder has some, or when it was chosen before.
export default function Latest({ saved, at }: { saved: boolean; at: string }) {
  const [on, setOn] = useState(saved ? "yes" : "no");
  const [found, setFound] = useState<Copies>({ git: 0, svn: 0 });
  useEffect(() => {
    let old = false;
    const timer = setTimeout(async () => {
      const copies = at.trim() ? await ask<Copies>("/api/check/copies", "POST", { at }).catch(() => ({ git: 0, svn: 0 })) : { git: 0, svn: 0 };
      if (!old) setFound(copies);
    }, 500);
    return () => { old = true; clearTimeout(timer); };
  }, [at]);
  const { git, svn } = found;
  if (!git && !svn && on === "no") return <input type="hidden" name="latest" value="no" />;
  return (
    <div className={styles.ignored}>
      <label>깃, SVN 폴더는 어떻게 할까요?
        <select name="latest" value={on} onChange={(e) => setOn(e.target.value)}>
          <option value="no">그대로 백업</option>
          <option value="yes">최신으로 받고 백업</option>
        </select>
      </label>
      <p className={styles.soft}>{git && svn ? `이 폴더 안에 깃 ${git}곳, SVN ${svn}곳이 있습니다.` : git ? `이 폴더 안에 깃 ${git}곳이 있습니다.` : svn ? `이 폴더 안에 SVN ${svn}곳이 있습니다.` : ""} {on === "yes" ? "아직 올리지 않은 작업이 있거나 로그인이 안 되는 곳은 건드리지 않고 그대로 백업하고, 백업 로그에 남깁니다." : ""}</p>
    </div>
  );
}
