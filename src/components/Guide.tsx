import { useState } from "react";
import { TOURS, type TourName } from "./Tour";
import { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./Backups.module.css";
import own from "./Guide.module.css";

// How to use the dashboard, in a popup. What it says is also what the tour shows.
const PARTS: [title: string, lines: string[]][] = [
  ["카드의 설정 채우는 법", [
    "백업 파일 최대 보관 개수: 백업을 몇 개까지 둘지 정합니다. 다 차면 오래된 것부터 정리합니다. 최신 것 하나만 두려면 1로 하세요.",
    "백업 주기와 시각: 요일이나 며칠마다를 고르고, 시작할 시각을 적습니다. 실패하거나 못 했을 때 다시 할지, 다음 주기까지 기다릴지도 고릅니다.",
    "백업 파일 양식: 덤프, 폴더 압축, 폴더 그대로 중에서 고릅니다. 덤프는 서버가 스스로 지원하는 백업입니다. 잘 모르겠으면 처음에 골라져 있는 것을 그대로 두세요.",
    "이름: 카드의 제목을 누르면 바꿀 수 있습니다.",
    "백업할 것: 서버 주소나 폴더 위치를 적습니다. 찾아보기를 누르면 폴더를 보면서 고를 수 있고, 퍼포스와 Gitea, SVN은 자동으로 찾기가 빈칸을 채워 줍니다. 서비스 이름도 찾아보기로 고릅니다.",
    "제외할 폴더: 일반 폴더에서 백업하지 않을 폴더를 + 추가로 하나씩 넣습니다. .git 같은 것은 눌러서 바로 넣을 수 있습니다.",
    "깃, SVN 폴더: 백업할 폴더 안에 있으면, 최신으로 받고 백업할지 그대로 백업할지 고릅니다.",
    "백업 파일 저장 위치: 디스크나 공유 폴더, 구글 드라이브 같은 클라우드를 고릅니다. 원본과 다른 디스크에 두는 것이 안전합니다.",
    "모두 테스트: 맞게 적었는지 한 번에 확인합니다. 틀린 칸에는 이유가 나옵니다. 다 되면 맨 아래의 저장을 누르세요.",
  ]],
  ["대시보드 설정", [
    "자동 시작: PC를 켤 때 이 프로그램도 저절로 켜집니다.",
    "알림: 백업이 끝나거나 실패하면 메일이나 슬랙 등으로 알려 줍니다.",
    "회원: 가입을 수락하고, 보기만 할지 설정까지 할지 정합니다.",
    "로그인: 다른 PC나 폰에서 여는 주소가 나옵니다.",
    "MCP: 클로드나 코덱스를 연결합니다.",
    "테마와 언어: 색과 글자를 바꿉니다. 지금 쓰는 브라우저에만 적용됩니다.",
  ]],
  ["화면 보는 법", [
    "백업 큐: 앞으로 언제 무엇을 백업하는지 보입니다. 맨 오른쪽이 오늘입니다.",
    "알: 저장되어 있는 백업입니다. 1이 가장 최근이고, 누르면 언제 만들었고 어디에 있는지 나옵니다.",
    "빨간색: 실패했거나 설정이 잘못된 것입니다. 카드에 이유가 나옵니다.",
    "간략히 보기: 백업마다 한 줄로 줄여서 봅니다. 카드 하나만 접으려면 카드 오른쪽 위의 화살표를 누르세요.",
    "버전업: 새 버전이 나오면 오른쪽 위의 버튼이 떱니다. 누르면 1분쯤 뒤 새 버전으로 다시 켜지고, 설정과 백업은 그대로입니다.",
  ]],
  ["저절로 되게 하려면", [
    "카드의 자동 백업을 켜고, 설정에서 백업 주기와 백업 시작 시각을 정하세요.",
    "이 프로그램이 켜져 있어야 백업합니다. 대시보드 설정의 자동 시작을 켜면 PC를 켤 때 저절로 켜집니다.",
    "대시보드 설정의 알림에서 메일이나 슬랙을 연결하면 실패했을 때 바로 압니다.",
  ]],
  ["되살리려면", [
    "카드의 되살리는 방법을 누르면 그 백업에 맞는 순서가 나옵니다.",
    "백업은 되살려 봐야 믿을 수 있습니다. 처음 한 번은 다른 폴더에 직접 되살려 보세요.",
  ]],
  ["알아 두세요", [
    "퍼포스, Gitea, SVN, Forgejo, GitLab은 기록과 파일이 어긋나지 않게 서버를 끄고 백업한 뒤 다시 켭니다. 아무도 쓰지 않는 시각으로 정하세요.",
    "이 프로그램은 자기가 만든 백업만 지웁니다. 원본과 다른 파일은 건드리지 않습니다.",
    "클로드나 코덱스를 연결하면 \"퍼포스 백업 설정해 줘\"처럼 말로 설정까지 시킬 수 있습니다. 제목 아래의 MCP 연결을 누르세요.",
  ]],
];

export default function Guide({ onTour }: { onTour: (names: TourName[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-tour="guide" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="help" />사용법</button>
      {open && (
        <Popup title="사용법" sign="help" onClose={() => setOpen(false)}>
          <div className={own.top}>
            <p>처음이시면 화면을 보면서 따라 해 보세요.</p>
            <button type="button" className={styles.primary} onClick={() => { setOpen(false); onTour(["start", "card"]); }}>튜토리얼 보기</button>
          </div>
          <h3 className={own.title}>처음 하는 순서</h3>
          <ol className={styles.steps}>
            <li><b>백업 추가</b><br />오른쪽 위의 백업 추가를 누르고 백업할 것을 고릅니다.</li>
            {TOURS.card.slice(0, 3).map(({ title, text }) => <li key={title}><b>{title.slice(3)}</b><br />{text}</li>)}
          </ol>
          {PARTS.map(([title, lines]) => <section key={title} className={own.part}><h3 className={own.title}>{title}</h3><ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul></section>)}
        </Popup>
      )}
    </>
  );
}
