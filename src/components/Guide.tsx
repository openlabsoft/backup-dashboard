import { useState, type ComponentProps } from "react";
import { SHAPES } from "@/lib/file-kind";
import { Shell, Tiny } from "./Egg";
import FileEgg from "./FileEgg";
import { Sign } from "./Icon";
import { VIEWS, type View } from "./Pcs";
import Popup from "./Popup";
import Steady from "./Steady";
import type { TourName } from "./Tour";
import styles from "./Backups.module.css";
import own from "./Guide.module.css";

const TOPICS = ["처음 시작", "알", "탭", "저장소", "정리", "복원", "설정"] as const;
type Topic = typeof TOPICS[number];
type Line = [sign: ComponentProps<typeof Sign>["of"], name: string, detail: string];

const TABS: Record<View, string> = {
  all: "백업 카드와 실행 상태",
  stores: "백업·복사 저장소 등록",
  board: "PC별 상태와 문제",
  month: "날짜별 백업 일정과 결과",
  drills: "백업 검사와 훈련 결과",
  files: "저장된 백업과 복사본",
  disks: "디스크별 남은 공간",
  daily: "하루 동안의 백업 결과",
  stats: "기간별 횟수와 성공률",
  logs: "작업 내역과 보관 설정",
};

const LINES: Record<Exclude<Topic, "알">, Line[]> = {
  "처음 시작": [
    ["add", "백업 추가", "폴더나 서버를 고르면 백업 카드 생성"],
    ["settings", "설정", "백업 대상과 저장 위치, 주기와 시각 저장"],
    ["try", "백업 테스트", "서버 중지나 백업 파일 저장 없이 단계별 점검"],
    ["run", "지금 백업", "다음 예약을 기다리지 않고 한 번 실행"],
  ],
  "탭": VIEWS.map(([id, name, sign]) => [sign, name, TABS[id]]),
  "저장소": [
    ["folder", "백업 저장소", "백업할 때 파일이 저장되는 곳"],
    ["copy", "복사 저장소", "이미 만든 백업을 따로 보관하는 곳"],
    ["egg", "백업 파일", "알을 같은 PC의 복사 저장소로 끌면 복사 또는 이동"],
    ["copy", "복사", "원래 위치와 복사 저장소 양쪽에 보관"],
    ["open", "이동", "복사본이 원본과 같은지 확인한 뒤에만 원본 삭제"],
  ],
  "정리": [
    ["egg", "파일 관리", "백업 파일 탭에서 카드마다 최신 몇 개만 보관"],
    ["remove", "백업 파일 삭제", "선택한 백업 파일 영구 삭제"],
    ["settings", "보관 설정", "기록 탭에서 선택한 PC의 기록을 최근 몇 년만 보관"],
    ["log", "기록 지우기", "최근 몇 년이나 몇 개만 남기거나 전체 삭제"],
    ["pc", "기록 삭제 범위", "필터와 선택에 관계없이 연결된 모든 PC"],
  ],
  "복원": [
    ["restore", "지금 훈련", "복원 훈련 탭에서 고른 백업을 임시 폴더에 풀어 검사"],
    ["egg", "파일별 보기", "백업 파일 탭에서 원하는 파일의 복원 훈련"],
    ["queue", "자동 복원 훈련", "카드별 훈련 주기와 다음 훈련 날짜"],
    ["log", "훈련 기록", "훈련 결과와 걸린 시간"],
    ["steps", "복원 방법", "백업 카드에서 종류별로 되살리는 순서 확인"],
  ],
  "설정": [
    ["power", "자동 시작", "대시보드 설정의 ‘시작, 중지’에서 PC와 함께 실행"],
    ["bell", "알림", "메일이나 슬랙으로 백업 결과 수신"],
    ["check", "회원", "가입 승인과 회원별 권한"],
    ["pc", "여러 PC 관리", "연결 정보로 여러 PC의 백업을 한곳에서 관리"],
    ["link", "MCP 연결", "클로드와 코덱스에서 백업 조회와 설정"],
  ],
};

function Eggs() {
  return (
    <div className={own.eggs}>
      <h3>알 하나는 백업 하나, 누르면 상세 정보</h3>
      <div className={own.shapes}>
        {SHAPES.map(([shape, name]) => <span key={shape}><Tiny of={shape} />{name}</span>)}
        <span><svg width="15" height="19" viewBox="-15 -21.5 31 39.5" aria-hidden="true"><Shell of={["whole", "split"]} /></svg>저장 위치마다 형식이 다름</span>
      </div>
      <div className={own.sample}>
        <div aria-hidden="true">
          <svg width="54" height="64" viewBox="-19 -22 38 45">
            <FileEgg shapes={["whole"]} places={[{ id: "local" }]} size={8 * 1024 ** 2} nth={1} fresh drill="ok" />
          </svg>
          <svg width="54" height="64" viewBox="-19 -22 38 45">
            <FileEgg shapes={["split"]} places={[{ id: "local" }, { id: "cloud", drive: {} }, { id: "a" }, { id: "b" }]} size={2 ** 31} nth={2} fresh={false} drill="failed" />
          </svg>
        </div>
        <div>
          <p>안쪽 그림은 저장 위치, +숫자는 추가 위치 수</p>
          <p>안쪽 글자는 용량, 오른쪽 아래 1은 최신 백업</p>
          <p>왼쪽 아래 ✓는 복원 훈련 성공, ×는 실패</p>
        </div>
      </div>
      <dl>
        <dt>알의 NEW</dt><dd>24시간 이내의 최신 백업</dd>
        <dt>탭의 NEW</dt><dd>아직 보지 않은 소식</dd>
        <dt>DISK FULL</dt><dd>디스크 관리 탭의 남은 공간 부족 경고</dd>
      </dl>
    </div>
  );
}

function Help({ onStart }: { onStart: () => void }) {
  const [topic, select] = useState<Topic>("처음 시작");
  return (
    <div className={own.guide}>
      <div className={own.topics} role="group" aria-label="도움말 주제">
        {TOPICS.map((name) => <button type="button" key={name} aria-pressed={topic === name} onClick={() => select(name)}>{name}</button>)}
      </div>
      <section key={topic} className={own.page} aria-label={topic}>
        {topic === "알" ? <Eggs /> : (
          <ol className={own.rows} data-tabs={topic === "탭" || undefined}>
            {LINES[topic].map(([sign, name, detail], i) => (
              <li key={name}>
                <span className={own.icon}><Sign of={sign} /></span>
                <div><b>{topic === "처음 시작" && <span>{i + 1}. </span>}{name}</b><p>{detail}</p></div>
              </li>
            ))}
          </ol>
        )}
      </section>
      <footer className={own.foot}><button type="button" className={styles.primary} onClick={onStart}><Sign of="run" />튜토리얼 보기</button></footer>
    </div>
  );
}

export default function Guide({ onTour }: { onTour: (names: TourName[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-tour="guide" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="help" /><Steady of={["사용법", "도움말"]} now="도움말" /></button>
      {open && (
        <Popup title="도움말" sign="help" onClose={() => setOpen(false)}>
          <Help onStart={() => { setOpen(false); onTour(["start", "card"]); }} />
        </Popup>
      )}
    </>
  );
}
