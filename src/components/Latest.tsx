import { useEffect, useState } from "react";
import styles from "./Backups.module.css";
import { Card } from "./Method";
import { ask } from "./SignIn";

type Copies = { git: number; svn: number; itself: boolean }; // itself: the folder is one, and does not only have some inside
const NONE: Copies = { git: 0, svn: 0, itself: false };

// Whether Git and SVN copies are brought up to date first. Only asked when the folder has some, or when it was chosen before.
export default function Latest({ saved, at }: { saved: boolean; at: string }) {
  const [on, setOn] = useState(saved ? "yes" : "no");
  const [found, setFound] = useState(NONE);
  useEffect(() => {
    let old = false;
    const timer = setTimeout(async () => {
      const copies = at.trim() ? await ask<Copies>("/api/check/copies", "POST", { at }).catch(() => NONE) : NONE;
      if (!old) setFound(copies);
    }, 500);
    return () => { old = true; clearTimeout(timer); };
  }, [at]);
  const { git, svn, itself } = found;
  if (!git && !svn && on === "no") return <input type="hidden" name="latest" value="no" />;
  return (
    <div className={styles.ignored}>
      <p><b>{itself ? (git ? "깃 폴더인 것 같습니다." : "SVN 폴더인 것 같습니다.") : git && svn ? `안에 깃 폴더 ${git}개, SVN 폴더 ${svn}개가 있습니다.` : git ? `안에 깃 폴더 ${git}개가 있습니다.` : svn ? `안에 SVN 폴더 ${svn}개가 있습니다.` : "깃, SVN 폴더"}</b>{(git || svn) ? " " + "추가로 지원하는 기능이 있습니다. 최신으로 받고 백업할 수 있어요." : null}</p>
      <div className={styles.ways} role="radiogroup" aria-label="깃, SVN 폴더">
        <Card group="latest" value="no" name="그대로 백업" about="지금 있는 그대로 백업합니다." can checked={on === "no"} onPick={() => setOn("no")} />
        <Card group="latest" value="yes" name="최신으로 받고 백업" about="백업할 때마다 먼저 최신으로 받습니다. 아직 올리지 않은 작업이 있거나 받을 수 없는 곳은 건드리지 않고 그대로 백업합니다." can checked={on === "yes"} onPick={() => setOn("yes")} />
      </div>
    </div>
  );
}
