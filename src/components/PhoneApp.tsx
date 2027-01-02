import { useState } from "react";
import type { PhoneRoad } from "@/lib/phone-way";
import type { NotifyView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { block, buttonState } from "./explain";
import { KeyFile, NOT_SET, Phones, useLink } from "./Phones";
import look from "./Phones.module.css";
import { PhoneAddress, PhoneDomain, PhoneOwn, PhoneWays } from "./PhoneWays";

const WAY = "phoneWay"; // the one looked at last, in this browser

// The app on a phone does more than tell. Whatever is changed here is saved at once, and it follows the same language, report and kinds of notices as the other ways.
export default function PhoneApp({ view: { phone } }: { view: NotifyView }) {
  const [round, setRound] = useState(0), [given, setGiven] = useState<number>(), link = useLink(phone.hasKey, round, given === round); // another key is asked about again
  const [said, setSaid] = useState<{ text: string; good?: boolean }>(), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const [way, setWay] = useState<PhoneRoad>(() => { const last = localStorage.getItem(WAY), on = { cloud: phone.hasKey, ip: phone.ip.on, own: phone.ip.ownOn, web: phone.web.on }, ways = Object.keys(on) as PhoneRoad[]; return ways.find((one) => one === last && on[one]) ?? ways.find((one) => on[one]) ?? "cloud"; }), cloud = way === "cloud";
  async function run(work: () => Promise<string>, meanwhile: string) {
    setBusy(true);
    setSaid({ text: meanwhile });
    try { setSaid({ text: await work(), good: true }); } catch (e) { setSaid({ text: (e as Error).message, good: false }); }
    setBusy(false);
  }
  const forget = () => {
    setSure(false);
    void run(async () => { await ask("/api/notify/phone", "DELETE"); setRound((n) => n + 1); return "삭제 완료"; }, "지우는 중");
  };
  const wait = buttonState(busy && "진행 중", "busy");
  return (
    <div data-box className={look.all}>
      <PhoneWays way={way} onWay={(next) => { setWay(next); localStorage.setItem(WAY, next); setSure(false); setSaid(undefined); }} />
      {cloud ? <KeyFile has={phone.hasKey} file={phone.file} link={link} round={round} onLinked={(state) => {
        if (state === "ok") setGiven(round + 1);
        setRound(round + 1);
        setSaid(state === "ok" ? { text: phone.list.some((p) => !p.leaving && !p.ip) ? "시험으로 보내 알림 확인 가능" : "이제 폰 연결 가능" } : undefined);
      }} /> : way === "ip" ? <PhoneAddress view={phone} /> : way === "own" ? <PhoneOwn view={phone} /> : <PhoneDomain view={phone} />}
      <Phones key={cloud ? String(phone.hasKey) : way + JSON.stringify({ ip: [phone.ip.on, phone.ip.url], own: [phone.ip.ownOn, phone.ip.own], web: phone.web }[way])} view={phone} way={way} />
      <div className={styles.connect}>
        {cloud && phone.hasKey && (sure
          ? <><button type="button" className={styles.danger} {...wait} onClick={forget}>정말 지우기</button><button type="button" className={styles.quiet} onClick={() => setSure(false)}>취소</button></>
          : <button type="button" className={styles.quiet} {...wait} onClick={() => setSure(true)}>설정 지우기</button>)}
        <p className={`${look.beside} ${said?.good === false ? styles.failed : said?.good ? styles.ok : styles.soft}`} role="status">{sure && phone.list.some((p) => p.leaving || p.paired && !p.ip) ? "폰 해제가 끝날 때까지 키 보관" : said?.text ?? ""}</p>
        <button type="button" {...block(busy ? "진행 중" : !phone.hasKey && !phone.ip.on && !phone.ip.ownOn && !phone.web.on && NOT_SET[way], busy)} onClick={() => void run(async () => (await ask<{ message: string }>("/api/notify/phone/test", "POST")).message, "보내는 중")}>시험으로 보내기</button>
      </div>
    </div>
  );
}
