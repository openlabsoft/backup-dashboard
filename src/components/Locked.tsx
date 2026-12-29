import { useState } from "react";
import styles from "./Backups.module.css";
import Fold from "./Fold";
import { Sign } from "./Icon";
import { me } from "./me";

type Line = [what: string, more: string];

const works = (): Line[] => [
  me.system === "windows" ? ["이 PC의 디스크 (D:, E: 등)", "윈도우가 켜지면 바로 쓸 수 있습니다. 외장 디스크도 꽂혀 있으면 됩니다."] : ["이 PC의 디스크", "PC가 켜지면 바로 쓸 수 있습니다."],
  ["구글 드라이브 API", "대시보드가 인터넷으로 바로 올립니다. 구글 드라이브 앱이 없어도 되고, 앱과 달리 PC에 캐시를 쌓지 않아서 용량도 절약됩니다."],
  ["원드라이브, 드롭박스, 아마존 S3 등 나머지 클라우드", "저장 위치 목록에 있는 것은 모두 대시보드가 인터넷으로 바로 올립니다."],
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
const mind: Line[] = [
  ["자동 시작을 켜 두세요", "대시보드 설정에 있습니다. 꺼져 있으면 PC를 켜도 대시보드가 켜지지 않아서 어떤 방법도 되지 않습니다."],
  ["PC가 절전 상태로 가지 않게 하세요", "PC가 꺼져 있거나 절전 상태이면 백업되지 않습니다. 놓친 백업은 다시 켜지면 합니다."],
];
const Lines = ({ lines }: { lines: (Line | [...Line, cure: string])[] }) => <ul>{lines.map(([what, more, cure]) => <li key={what}><b>{what}</b><span>{more}</span>{cure && <p><em>해결 방법</em><span>{cure}</span></p>}</li>)}</ul>;

// Which places work after the PC was switched on, while nobody has signed in yet, and what to do about the others. Folded, so there is room for all of it.
export default function Locked() {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.must} role="note">
      <button type="button" className={styles.unfolds} aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>필독</b><span>PC를 켜고 로그인하지 않은 잠금 화면에서 지원 상황<em>{me.system === "windows" ? "첫 로그인 이후에는 문제 없음. 그 뒤의 잠금 화면도 문제 없음. (G:, Z: 드라이브만 예외)" : "첫 로그인 이후에는 문제 없음. 그 뒤의 잠금 화면도 문제 없음."}</em></span><small>{open ? "접기" : "펴기"}</small><Sign of="down" />
      </button>
      <Fold open={open}>
        <div className={styles.told}>
          <section><h4 className={styles.ok}>지원되는 방식</h4><Lines lines={works()} /></section>
          <section><h4 className={styles.failed}>지원 안 되는 방식</h4><Lines lines={fails()} /></section>
          <section><h4>꼭 확인하세요</h4><Lines lines={mind} /></section>
          <p className={styles.soft}>{me.system === "windows" ? "G:와 Z:만 예외인 까닭: 자동 시작으로 켜진 대시보드는 로그인한 뒤에도 G:나 Z:를 쓰지 못할 수 있습니다. 위의 해결 방법대로 하면 됩니다." : "로그인한 뒤에 화면만 잠근 것은 괜찮습니다. 연결된 폴더도 그대로 있습니다."}</p>
        </div>
      </Fold>
    </div>
  );
}
