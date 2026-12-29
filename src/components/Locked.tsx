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
const API = "\"백업 파일 저장 위치\"에서 폴더 대신 \"구글 드라이브 API\"를 고르세요. 연결하는 방법은 고른 뒤에 나오는 \"사용법 보기\"에 있습니다.";
const fails = (): [...Line, cure: string][] => (me.system === "windows" ? [
  ["구글 드라이브 앱의 폴더 (G: 등)", "앱이 로그인한 뒤에 켜지기 때문에, 그 전에는 G:가 아예 없습니다.", API],
  ["네트워크 드라이브 (Z: 등)", "Z: 같은 글자는 로그인한 사람에게만 연결됩니다.", "Z: 대신 \\\\PC이름\\폴더 주소를 적고, 바로 아래 줄의 해결 방법도 따라 하세요."],
  ["다른 PC의 공유 폴더 (\\\\PC이름\\폴더)", "자동 시작으로 켜진 대시보드는 시스템 계정이라 대개 들어가지 못합니다.", "두 PC가 같은 회사 도메인에 있으면 그 공유 폴더의 권한에 이 PC를 추가하세요. 도메인이 없으면 이 PC의 디스크나 클라우드에 저장하세요."],
] : [
  ["구글 드라이브 앱의 폴더", "앱이 로그인한 뒤에 켜지기 때문에, 그 전에는 폴더가 없습니다.", API],
  ["로그인할 때 연결되는 네트워크 폴더", "로그인하기 전에는 연결되어 있지 않습니다.", "로그인할 때가 아니라 PC가 켜질 때 연결되게 바꾸세요."],
]);
const mind = (): Line[] => [
  ["자동 시작을 켜 두세요", "대시보드 설정에 있습니다. 꺼져 있으면 PC를 켜도 대시보드가 켜지지 않아서 어떤 방법도 되지 않습니다."],
  ...(me.system === "windows" ? [] : [["sudo로 등록하세요", "대시보드를 sudo로 켠 상태에서 자동 시작을 켜야 로그인하지 않아도 켜집니다."] as Line]),
  ["PC가 절전 상태로 가지 않게 하세요", "PC가 꺼져 있거나 절전 상태이면 백업되지 않습니다. 놓친 백업은 다시 켜지면 합니다."],
];
const Lines = ({ lines }: { lines: (Line | [...Line, cure: string])[] }) => <ul>{lines.map(([what, more, cure]) => <li key={what}><b>{what}</b><span>{more}</span>{cure && <p><em>해결 방법</em><span>{cure}</span></p>}</li>)}</ul>;

// Which places work after the PC was switched on, while nobody has signed in yet, and what to do about the others. Folded, so there is room for all of it.
export default function Locked() {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.must} role="note">
      <button type="button" className={styles.unfolds} aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>필독</b><span>잠금 화면에서 지원 현황 (로그인한 상태에서는 해당 사항 아님)</span><small>{open ? "접기" : "펴기"}</small><Sign of="down" />
      </button>
      <Fold open={open}>
        <div className={styles.told}>
          <section><h4 className={styles.ok}>지원되는 방식</h4><ul className={styles.all}>{works().map((one) => <li key={one}><Sign of="check" />{one}</li>)}</ul><p>PC가 켜지고 인터넷만 되면, 로그인하지 않아도 대시보드가 직접 저장합니다. 첫 로그인 뒤에 화면을 잠가도 똑같이 됩니다.</p></section>
          <section><h4 className={styles.failed}>지원 안 되는 방식</h4><Lines lines={fails()} /></section>
          <section><h4>꼭 확인하세요</h4><Lines lines={mind()} /></section>
          <p className={styles.soft}>{me.system === "windows" ? "지원 안 되는 방식은 로그인한 뒤에도 안 될 수 있습니다. 자동 시작으로 켜진 대시보드는 로그인한 사람의 드라이브를 볼 수 없기 때문입니다. 해결 방법대로 하면 됩니다." : "로그인한 뒤에 화면만 잠근 것은 괜찮습니다. 연결된 폴더도 그대로 있습니다."}</p>
        </div>
      </Fold>
    </div>
  );
}
