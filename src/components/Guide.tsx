import { useState } from "react";
import { TOURS, type TourName } from "./Tour";
import { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./Backups.module.css";
import own from "./Guide.module.css";

// How to use the dashboard, in a popup. What it says is also what the tour shows.
const PARTS: [title: string, lines: string[]][] = [
  ["화면 보는 법", [
    "백업 큐: 앞으로 언제 무엇을 백업하는지 보입니다. 맨 오른쪽이 오늘입니다.",
    "알: 저장되어 있는 백업입니다. 1이 가장 최근이고, 누르면 언제 만들었고 어디에 있는지 나옵니다.",
    "빨간색: 실패했거나 설정이 잘못된 것입니다. 카드에 이유가 나옵니다.",
    "간략히 보기: 백업마다 한 줄로 줄여서 봅니다. 카드 하나만 접으려면 카드 오른쪽 위의 화살표를 누르세요.",
  ]],
  ["저절로 되게 하려면", [
    "카드의 자동 백업을 켜고, 설정에서 주기와 백업 시작 시각을 정하세요.",
    "이 프로그램이 켜져 있어야 백업합니다. 대시보드 설정의 자동 시작을 켜면 PC를 켤 때 저절로 켜집니다.",
    "대시보드 설정의 알림에서 메일이나 카카오톡을 연결하면 실패했을 때 바로 압니다.",
  ]],
  ["되살리려면", [
    "카드의 되살리는 방법을 누르면 그 백업에 맞는 순서가 나옵니다.",
    "백업은 되살려 봐야 믿을 수 있습니다. 처음 한 번은 다른 폴더에 직접 되살려 보세요.",
  ]],
  ["알아 두세요", [
    "퍼포스와 Gitea는 백업하는 동안 서버를 잠깐 껐다가 다시 켭니다. 아무도 쓰지 않는 시각으로 정하세요.",
    "이 프로그램은 자기가 만든 백업만 지웁니다. 원본과 다른 파일은 건드리지 않습니다.",
    "클로드나 코덱스를 연결하면 말로 물어보고 시킬 수 있습니다. 대시보드 설정의 MCP에 방법이 있습니다.",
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
            <li><b>추가</b><br />오른쪽 위의 추가를 누르고 백업할 것을 고릅니다.</li>
            {TOURS.card.slice(0, 3).map(({ title, text }) => <li key={title}><b>{title.slice(3)}</b><br />{text}</li>)}
          </ol>
          {PARTS.map(([title, lines]) => <section key={title} className={own.part}><h3 className={own.title}>{title}</h3><ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul></section>)}
        </Popup>
      )}
    </>
  );
}
