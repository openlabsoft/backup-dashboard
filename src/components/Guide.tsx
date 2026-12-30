import { useState } from "react";
import { SHAPES } from "@/lib/file-kind";
import FileEgg from "./FileEgg";
import { Shell, Tiny } from "./Egg";
import { TOURS, type TourName } from "./Tour";
import { Sign } from "./Icon";
import Popup from "./Popup";
import Steady from "./Steady";
import styles from "./Backups.module.css";
import own from "./Guide.module.css";

// Dashboard help. What it says is also what the tour shows.
const PARTS: [title: string, lines: string[]][] = [
  ["백업 카드의 설정 채우는 법", [
    "백업 파일 최대 보관 개수: 다 차면 오래된 것부터 정리. 1은 최신 것 하나만 보관",
    "백업 주기와 시각: 요일 또는 며칠마다, 시작 시각. 실패하거나 못 했을 때 다시 하기 또는 다음 백업 때까지 기다리기",
    "백업 파일 양식: 덤프, 폴더 압축, 폴더 그대로. 덤프는 서버가 스스로 지원하는 백업. 처음에 선택된 것이 기본 추천",
    "이름: 백업 카드 제목을 누르면 변경",
    "백업 대상: 서버 주소나 폴더 위치. 찾아보기로 폴더와 서비스 이름 선택. 퍼포스, Gitea, SVN은 자동으로 찾기 지원",
    "제외할 폴더: 일반 폴더 백업에서 뺄 폴더. .git 같은 것은 누르면 바로 추가",
    "깃, SVN 폴더: 원본 폴더 안에 있으면 최신으로 받고 백업 또는 그대로 백업",
    "백업 파일 저장 위치: 디스크, 공유 폴더, 구글 드라이브 같은 클라우드. 원본과 다른 디스크가 안전",
    "모두 테스트: 모든 칸을 한 번에 확인. 틀린 칸에 이유 표시",
  ]],
  ["대시보드 설정", [
    "자동 시작: PC가 켜질 때 프로그램도 자동 실행",
    "알림: 백업 성공과 실패를 메일이나 슬랙 등으로 전송",
    "회원: 가입 수락, 권한 설정",
    "로그인: 다른 PC나 폰에서 여는 주소 표시",
    "MCP: 클로드나 코덱스 연결",
    "테마와 언어: 색과 글자. 지금 쓰는 브라우저에만 적용",
  ]],
  ["화면 보는 법", [
    "탭의 NEW는 아직 보지 않은 새 소식",
    "디스크 관리 탭의 DISK FULL은 남은 공간 부족",
    "백업 일정에서 다음 백업 날짜와 시각 확인",
    "카드 접기로 백업 목록을 한 줄씩 표시",
    "빨간색: 실패 또는 잘못된 설정. 백업 카드에 이유 표시",
  ]],
  ["자동으로 하려면", [
    "백업 카드의 자동 백업 켜기, 설정의 백업 주기와 백업 시작 시각",
    "프로그램이 켜져 있을 때만 백업. 대시보드 설정의 자동 시작을 켜면 PC가 켜질 때 자동 실행",
    "대시보드 설정의 알림에서 메일이나 슬랙 연결",
  ]],
  ["되살리려면", [
    "백업 카드의 복원 방법에 백업별 순서 표시",
    "처음 한 번은 다른 폴더에 되살려 보는 확인 권장",
  ]],
  ["참고", [
    "퍼포스, Gitea, SVN, Forgejo, GitLab은 기록과 파일이 어긋나지 않게 서버를 끄고 백업한 뒤 다시 켬. 아무도 쓰지 않는 시각 권장",
    "이 프로그램이 만든 백업만 삭제. 원본과 다른 파일은 건드리지 않음",
  ]],
];

function EggGuide() {
  return (
    <section className={own.part}>
      <h3 className={own.title}>알 하나가 백업 하나</h3>
      <div className={own.key}>
        <div className={own.shapes}>
          {SHAPES.map(([shape, name]) => <span key={shape}><Tiny of={shape} />{name}</span>)}
          <span><svg width="15" height="19" viewBox="-15 -21.5 31 39.5" aria-hidden="true"><Shell of={["whole", "split"]} /></svg>위치마다 다른 형식</span>
        </div>
        <div className={own.sample}>
          <svg width="56" height="66" viewBox="-19 -22 38 45" aria-hidden="true">
            <FileEgg shapes={["whole"]} places={[{ id: "local" }]} size={8388608} nth={1} fresh drill="ok" />
          </svg>
          <div>
            <p>안쪽 그림은 저장 위치, 글자는 용량</p>
            <p>오른쪽 아래는 최신순, 1이 가장 최근</p>
            <p>NEW는 24시간 이내의 최신 백업</p>
          </div>
        </div>
        <div className={own.sample}>
          <svg width="56" height="66" viewBox="-19 -22 38 45" aria-hidden="true">
            <FileEgg shapes={["split"]} places={[{ id: "local" }, { id: "cloud", drive: {} }, { id: "a" }, { id: "b" }]} size={2 ** 31} nth={2} fresh={false} drill="failed" />
          </svg>
          <div>
            <p>왼쪽 아래 ✓는 복원 훈련 성공, ×는 실패</p>
            <p>+숫자는 더 있는 저장 위치 수</p>
          </div>
        </div>
      </div>
      <ul>
        <li>알을 누르면 백업 날짜와 저장 위치 등 상세 정보</li>
        <li>백업 파일 탭에서 같은 PC의 복사 저장소로 끌면 복사 또는 이동</li>
      </ul>
    </section>
  );
}

export default function Guide({ onTour }: { onTour: (names: TourName[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* The previous translation only reserves space, so the toolbar stays put. */}
      <button type="button" data-tour="guide" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="help" /><Steady of={["사용법", "도움말"]} now="도움말" /></button>
      {open && (
        <Popup title="도움말" sign="help" onClose={() => setOpen(false)}>
          <div className={own.top}>
            <p>화면을 보면서 안내</p>
            <button type="button" className={styles.primary} onClick={() => { setOpen(false); onTour(["start", "card"]); }}>튜토리얼 보기</button>
          </div>
          <h3 className={own.title}>처음 하는 순서</h3>
          <ol className={styles.steps}>
            <li><b>백업 추가</b><br />백업할 폴더나 서버 선택</li>
            {TOURS.card.slice(0, 3).map(({ title, text }) => <li key={title}><b>{title}</b><br />{text}</li>)}
          </ol>
          <EggGuide />
          {PARTS.map(([title, lines]) => <section key={title} className={own.part}><h3 className={own.title}>{title}</h3><ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul></section>)}
        </Popup>
      )}
    </>
  );
}
