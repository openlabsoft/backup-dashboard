import { useState } from "react";
import { createPortal } from "react-dom";
import { language } from "@/i18n";
import styles from "./Backups.module.css";
import own from "./ConnectHelp.module.css";
import { Sign } from "./Icon";
import Look from "./Look";
import type { Picture } from "./pictures";
import { FIREBASE_KEYS } from "./places";
import Popup from "./Popup";
import { Tabs } from "./Renew";
import look from "./Renew.module.css";

// Screens with made-up data, in Korean and in English; the other languages have the English ones. What to press is marked in them.
const shot = (name: string): Picture => ({ shot: `/guide/connect-${name}-${language === "ko" ? "ko" : "en"}.webp` });
type Seen = { on: "PC" | "폰" | "파이어베이스"; of: Picture };
const STEPS: { text: string; seen: Seen[]; link?: boolean }[] = [
  { text: "파이어베이스에서 받은 키 파일을 고르고 \"연결\"을 눌러 \"연동됨\" 확인", link: true, seen: [
    { on: "파이어베이스", of: { menu: ["일반(General)", "클라우드 메시징(Cloud Messaging)", "서비스 계정(Service accounts)"], on: 2, title: "프로젝트 설정(Project settings)", press: "새 비공개 키 생성(Generate new private key)" } },
    { on: "PC", of: shot("key") },
  ] },
  { text: "앱에서 \"QR 스캔\"을 누르고 PC 화면의 QR 비추기", seen: [{ on: "폰", of: shot("app-scan") }, { on: "PC", of: shot("qr") }] },
  { text: "또는 PC에서 \"복사\"한 코드를 앱의 \"코드 입력\"에 붙여넣기", seen: [{ on: "PC", of: shot("code") }, { on: "폰", of: shot("app-enter") }, { on: "폰", of: shot("app-paste") }] },
  { text: "\"시험으로 보내기\"를 눌러 폰에 알림이 오는지 확인", seen: [{ on: "PC", of: shot("test") }] },
];

// How a phone is connected, in pictures. The app tells the same in the same words.
export default function ConnectHelp() {
  const [open, setOpen] = useState(false), [at, setAt] = useState(0), last = STEPS.length - 1;
  return (
    <>
      <button type="button" className={own.ask} aria-haspopup="dialog" onClick={() => { setAt(0); setOpen(true); }}><Sign of="help" />연결 방법</button>
      {open && createPortal(
        <Popup broad title="연결 방법" sign="help" onClose={() => setOpen(false)}>
          <div className={`${look.guide} ${own.guide}`}>
            <Tabs names={STEPS.map(() => "")} at={at} onPick={setAt} />
            <div className={look.all}>{STEPS.map(({ text, seen, link }, i) => (
              <div key={text} className={look.step} data-on={i === at || undefined}>
                <p className={look.lead}><span>{text}</span>{link && <a href={FIREBASE_KEYS} target="_blank" rel="noopener noreferrer">키 받는 곳 바로가기</a>}</p>
                <div className={own.seen} data-many={seen.length} data-wide={link || undefined}>{seen.map(({ on, of }, n) => <figure key={n}><figcaption>{on}</figcaption><Look of={of} /></figure>)}</div>
              </div>
            ))}</div>
            <p className={own.last}><Sign of="link" />QR과 코드는 2시간 동안 한 번만 사용 가능. 안 되면 "새로 만들기"</p>
            <footer className={look.foot}>
              <button type="button" onClick={() => setAt(Math.max(0, at - 1))}>이전</button>
              <button type="button" className={styles.primary} onClick={() => (at === last ? setOpen(false) : setAt(at + 1))}>{at === last ? "닫기" : "다음"}</button>
            </footer>
          </div>
        </Popup>, document.querySelector(`.${styles.main}`) ?? document.body
      )}
    </>
  );
}
