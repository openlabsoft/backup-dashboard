import { buttonState } from "./explain";
import { useCallback, useEffect, useRef, useState } from "react";
import { TOLD, ask } from "./Autostart";
import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import { me } from "./me";

// Without autostart there are no backups after the PC was switched off and on. So it is asked for at the start, and as long as it is off it says so.
export default function Stay() {
  const [state, setState] = useState<"look" | "on" | "off" | "busy">("look");
  const [said, setSaid] = useState("");
  const begun = useRef(false);
  const turnOn = useCallback(async () => {
    setState("busy");
    setSaid("");
    try {
      const { on } = await ask(true);
      setState(on ? "on" : "off");
    } catch (e) {
      setSaid((e as Error).message);
      setState("off");
    }
  }, []);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    const wanted = me.stay;
    me.stay = false;
    void ask().then(({ on }) => (on ? setState("on") : wanted ? turnOn() : setState("off")), () => setState("on")); // not known: say nothing
  }, [turnOn]);
  // Changed in the settings, or somewhere else while this page was not looked at.
  useEffect(() => {
    const told = (e: Event) => setState((was) => (was === "busy" ? was : (e as CustomEvent<boolean>).detail ? "on" : "off"));
    const back = () => { if (!document.hidden) ask().catch(() => {}); };
    window.addEventListener(TOLD, told);
    document.addEventListener("visibilitychange", back);
    return () => { window.removeEventListener(TOLD, told); document.removeEventListener("visibilitychange", back); };
  }, []);
  if (state === "look" || state === "on") return null;
  return (
    <div className={styles.stay} role="status">
      <Sign of="power" />
      <p><b>자동 시작 꺼짐</b> <span>{state === "busy" ? (me.system === "windows" ? "윈도우 허용 창에서 \"예\" 대기 중" : "등록 중") : said}</span></p>
      <button type="button" {...buttonState(state === "busy" && "등록 중", "busy")} onClick={turnOn}>자동 시작 켜기</button>
    </div>
  );
}
