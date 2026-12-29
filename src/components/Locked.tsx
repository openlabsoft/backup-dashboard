import { useState } from "react";
import styles from "./Backups.module.css";
import Fold from "./Fold";
import { Sign } from "./Icon";
import { me } from "./me";
import { CLOUDS } from "@/lib/steps";

type Line = [what: string, more: string];

const works = (): string[] => [
  ...(me.system === "windows" ? ["이 PC의 디스크 (C:, D: 등)", "이 PC에 꽂힌 외장 디스크"] : ["이 PC의 디스크"]),
  "구글 드라이브 API", ...Object.values(CLOUDS),
];
const API = "\"백업 파일 저장 위치\"에서 폴더 대신 \"구글 드라이브 API\" 사용. 연결 방법은 \"사용법 보기\"에 있음";
const fails = (): [...Line, cure: string][] => (me.system === "windows" ? [
  ["구글 드라이브 앱의 폴더 (G: 등)", "로그인한 뒤에 앱이 켜지므로 그 전에는 G: 없음", API],
  ["네트워크 드라이브 (Z: 등)", "Z: 같은 글자는 로그인한 사람에게만 연결", "Z: 대신 \\\\PC이름\\폴더 주소 사용. 아래 줄의 해결 방법도 필요"],
  ["다른 PC의 공유 폴더 (\\\\PC이름\\폴더)", "자동 시작된 대시보드는 시스템 계정이라 대개 접근 불가", "같은 회사 도메인: 공유 폴더 권한에 이 PC 추가. 도메인 없음: 이 PC의 디스크나 클라우드에 저장"],
] : [
  ["구글 드라이브 앱의 폴더", "로그인한 뒤에 앱이 켜지므로 그 전에는 폴더 없음", API],
  ["로그인할 때 연결되는 네트워크 폴더", "로그인 전에는 연결 안 됨", "로그인할 때가 아니라 PC가 켜질 때 연결되는 설정 필요"],
]);
const mind = (): Line[] => [
  ["자동 시작", "대시보드 설정에 있음. 꺼져 있으면 PC를 켜도 대시보드가 켜지지 않아 모든 방식 불가"],
  ...(me.system === "windows" ? [] : [["sudo로 등록", "대시보드를 sudo로 켠 상태에서 자동 시작을 켜야 로그인 없이 실행"] as Line]),
  ["PC 절전 끄기", "PC가 꺼져 있거나 절전 상태이면 백업 안 됨. 놓친 백업은 다시 켜지면 실행"],
];
const Lines = ({ lines }: { lines: (Line | [...Line, cure: string])[] }) => <ul>{lines.map(([what, more, cure]) => <li key={what}><b>{what}</b><span>{more}</span>{cure && <p><em>해결 방법</em><span>{cure}</span></p>}</li>)}</ul>;

// Which places work after the PC was switched on, while nobody has signed in yet, and what to do about the others. Folded, so there is room for all of it.
export default function Locked() {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.must} role="note">
      <button type="button" className={styles.unfolds} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>잠금 화면에서 지원 현황 (로그인한 상태에서는 해당 사항 아님)</span><small>{open ? "접기" : "펴기"}</small><Sign of="down" />
      </button>
      <Fold open={open}>
        <div className={styles.told}>
          <section><h4 className={styles.ok}>지원되는 방식</h4><ul className={styles.all}>{works().map((one) => <li key={one}><Sign of="check" />{one}</li>)}</ul><p>PC가 켜지고 인터넷만 되면 로그인 없이 저장. 첫 로그인 뒤 화면을 잠가도 같음</p></section>
          <section><h4>지원 안 되는 방식</h4><Lines lines={fails()} /></section>
          <section><h4>필요한 조건</h4><Lines lines={mind()} /></section>
          <p className={styles.soft}>{me.system === "windows" ? "자동 시작된 대시보드는 로그인한 사람의 드라이브를 볼 수 없어, 지원 안 되는 방식은 로그인한 뒤에도 안 될 수 있음. 해결 방법은 위와 같음" : "로그인한 뒤 화면만 잠근 상태는 문제없음. 연결된 폴더 유지"}</p>
        </div>
      </Fold>
    </div>
  );
}
