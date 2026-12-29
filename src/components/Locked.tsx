import { useState } from "react";
import { CLOUDS } from "@/lib/steps";
import styles from "./Backups.module.css";
import Fold from "./Fold";
import { Sign } from "./Icon";
import { me } from "./me";

type Line = { what: string; more?: string; cure?: string };

const works = (): Line[] => [
  ...(me.system === "windows" ? ["이 PC의 디스크 (C:, D: 등)", "이 PC에 꽂힌 외장 디스크"] : ["이 PC의 디스크"]),
  "구글 드라이브 API", ...Object.values(CLOUDS),
].map((what) => ({ what }));
const API = "저장 위치를 \"구글 드라이브 API\"로 변경";
const fails = (): Line[] => (me.system === "windows" ? [
  { what: "구글 드라이브 앱의 폴더 (G: 등)", more: "로그인한 뒤에 앱이 켜지므로 그 전에는 G: 없음", cure: API },
  { what: "네트워크 드라이브 (Z: 등)", more: "Z: 같은 글자는 로그인한 사람에게만 연결", cure: "\\\\PC이름\\폴더 주소와 접근 권한" },
  { what: "다른 PC의 공유 폴더 (\\\\PC이름\\폴더)", more: "자동 시작된 대시보드는 시스템 계정이라 대개 접근 불가", cure: "같은 회사 도메인이면 공유 폴더 권한에 이 PC 추가" },
] : [
  { what: "구글 드라이브 앱의 폴더", more: "로그인한 뒤에 앱이 켜지므로 그 전에는 폴더 없음", cure: API },
  { what: "로그인할 때 연결되는 네트워크 폴더", more: "로그인 전에는 연결 안 됨", cure: "PC가 켜질 때 연결되는 설정" },
]);
const needs = (): Line[] => [
  { what: me.system === "windows" ? "자동 시작 켜짐" : "sudo로 등록한 자동 시작", more: "꺼져 있으면 PC를 켜도 대시보드가 켜지지 않음" },
  { what: "PC 절전 꺼짐", more: "절전 상태에서는 백업 안 됨. 놓친 백업은 다시 켜지면 실행" },
];

function Part({ title, tone, lines }: { title: string; tone?: "yes" | "no"; lines: Line[] }) {
  return (
    <section data-tone={tone}>
      <h4>{tone && <Sign of={tone === "yes" ? "check" : "close"} />}{title}</h4>
      <ul>{lines.map(({ what, more, cure }) => <li key={what}><b>{what}</b>{more && <span>{more}</span>}{cure && <span><em>해결 방법</em> {cure}</span>}</li>)}</ul>
    </section>
  );
}

// Which folders work after the PC was switched on, while nobody has signed in yet, and what there is for the others. What is on the internet always works, and is told too.
export default function Locked() {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.must} role="note">
      <button type="button" className={styles.unfolds} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>잠금 화면에서 지원 현황 (로그인한 상태에서는 해당 사항 아님)</span><small>{open ? "접기" : "펴기"}</small><Sign of="down" />
      </button>
      <Fold open={open}>
        <div className={styles.told}>
          <Part title="지원" tone="yes" lines={works()} />
          <Part title="미지원" tone="no" lines={fails()} />
          <Part title="필요한 조건" lines={needs()} />
          {me.system === "windows" && <p className={styles.soft}>자동 시작된 대시보드에서는 로그인한 뒤에도 미지원 폴더 사용 불가</p>}
        </div>
      </Fold>
    </div>
  );
}
