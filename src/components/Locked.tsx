import { useState } from "react";
import { CLOUDS } from "@/lib/steps";
import styles from "./Backups.module.css";
import Arrow from "./Arrow";
import Fold from "./Fold";
import { Sign } from "./Icon";
import { systemOf } from "./me";

type Line = { what: string; reason?: string };

const works = (): Line[] => [
  ...(systemOf() === "windows" ? ["이 PC의 디스크", "이 PC에 꽂힌 외장 디스크"] : ["이 PC의 디스크"]),
  "구글 드라이브 API", ...Object.values(CLOUDS),
].map((what) => ({ what }));
const fails = (): Line[] => (systemOf() === "windows" ? [
  { what: "구글 드라이브 앱의 폴더", reason: "로그인한 사용자에게만 보임" },
  { what: "네트워크 드라이브", reason: "로그인한 사용자에게만 연결됨" },
  { what: "다른 PC의 공유 폴더", reason: "시스템 계정에 접속 권한이 없을 수 있음" },
] : [
  { what: "구글 드라이브 앱의 폴더", reason: "로그인한 사용자에게만 보임" },
  { what: "로그인할 때 연결되는 네트워크 폴더", reason: "로그인 전에는 연결되지 않음" },
]);
const needs = (): Line[] => [
  { what: systemOf() === "windows" ? "자동 시작 켜짐" : "sudo로 등록한 자동 시작" },
  { what: "PC 절전 꺼짐" },
];

function Part({ title, tone, lines }: { title: string; tone?: "yes" | "no"; lines: Line[] }) {
  return (
    <section data-tone={tone}>
      <h4>{tone && <Sign of={tone === "yes" ? "check" : "close"} />}{title}</h4>
      <ul>{lines.map(({ what, reason }) => <li key={what}><b>{what}</b>{reason && <span>{reason}</span>}</li>)}</ul>
    </section>
  );
}

// Which folders work after the PC was switched on, while nobody has signed in yet, and what there is for the others. What is on the internet always works, and is told too.
export default function Locked() {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.must} role="note">
      <button type="button" className={styles.unfolds} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>잠금 화면에서 저장소 업로드 지원 현황</span><Arrow open={open} />
      </button>
      <Fold open={open}>
        <div className={styles.told}>
          <Part title="지원" tone="yes" lines={works()} />
          <Part title="미지원" tone="no" lines={fails()} />
          <Part title="필요한 조건" lines={needs()} />
        </div>
      </Fold>
    </div>
  );
}
