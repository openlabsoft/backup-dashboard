import { block } from "./explain";
import { useEffect, useState } from "react";
import { FIXED } from "@/lib/fixed";
import type { VersionView } from "@/lib/types";
import { may } from "./me";
import styles from "./Backups.module.css";

// Developer mode asks often only for a while after the page was opened, which an update does too, or after the mode was switched on.
let since = Date.now();
export const PACE = "backup-version-pace"; // developer mode was switched on or off
const LONG = 10 * 60 * 1000; // an update that takes longer went wrong

async function ask(now = false): Promise<VersionView | null> {
  try {
    const r = await fetch(`/api/version${now ? "?now=1" : ""}`);
    return r.ok ? await r.json() : null;
  } catch {
    return null; // not running, or being updated
  }
}

// The version, and in its place a button when the repository has a newer one. Nothing is taken without the button.
export default function Version({ busy, updating, onUpdating }: { busy: boolean; updating: boolean; onUpdating: (on: boolean) => void }) {
  const [seen, setSeen] = useState<VersionView | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (updating) return;
    let turn = 0, every: number = FIXED.version;
    let timer: ReturnType<typeof setTimeout>;
    // Looks, and then again after a while. Only the newest round goes on.
    const look = async () => {
      const mine = ++turn;
      clearTimeout(timer);
      const v = await ask();
      if (mine !== turn) return;
      if (v) { setSeen(v); every = v.every ?? every; }
      timer = setTimeout(look, Date.now() - since < FIXED.versionDevFor ? every : FIXED.version);
    };
    const again = () => { since = Date.now(); void look(); };
    void look();
    window.addEventListener(PACE, again);
    return () => { turn++; clearTimeout(timer); window.removeEventListener(PACE, again); };
  }, [updating]);

  // The program is back once it reports another start than before.
  useEffect(() => {
    if (!updating || !seen) return;
    const began = Date.now();
    const timer = setInterval(async () => {
      const v = await ask();
      if (v && v.started !== seen.started) return location.reload();
      if (Date.now() - began < LONG) return;
      clearInterval(timer);
      setNote("프로그램이 다시 켜지지 않음. 켜 둔 PC의 프로그램 창 확인 필요");
    }, 2000);
    return () => clearInterval(timer);
  }, [updating, seen]);

  useEffect(() => {
    if (!note || updating) return;
    const timer = setTimeout(() => setNote(""), 7000);
    return () => clearTimeout(timer);
  }, [note, updating]);

  async function update() {
    setNote("");
    onUpdating(true);
    const r = await fetch("/api/version", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    if (r?.ok) return;
    onUpdating(false);
    setNote((await r?.json().catch(() => null))?.error ?? "프로그램에 연결할 수 없음");
  }

  async function checkNow() {
    setNote("확인 중");
    const v = await ask(true);
    if (v) setSeen(v);
    setNote(!v ? "프로그램에 연결할 수 없음" : v.error || (v.behind ? "" : "방금 확인함"));
  }

  if (!seen) return null;
  const said = note || seen.failed; // why the repository could not be asked is told when the version is pressed
  return (
    <div className={styles.version}>
      {/* While it is updated the button stays as it is, only with a wheel on it, so that nothing around it moves. */}
      {updating || (seen.behind > 0 && may("admin"))
          ? <button className={updating ? styles.turning : styles.newer} disabled={updating} {...block(busy && "백업이 끝난 뒤 가능")} aria-label={updating ? "버전업 중" : undefined} title={updating ? undefined : busy ? "백업이 끝난 뒤 가능" : seen.commits.join("\n")} onClick={update}><span>버전업 ({seen.behind})</span></button>
          : <button className={`${styles.quiet} ${styles.chip}`} title="새 버전 확인" onClick={checkNow}><span>버전 {seen.number ?? "모름"}</span><span className={seen.error ? styles.off : styles.ok}>{seen.error ? "오류" : "최신"}</span></button>}
      {(updating ? note : said) && <p className={styles.note} role="status">{updating ? note : said}</p>}
    </div>
  );
}
