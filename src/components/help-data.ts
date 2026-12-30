import type { ComponentProps } from "react";
import { restoreGuides } from "./RestoreLinks";
import type { Sign } from "./Icon";

type Icon = ComponentProps<typeof Sign>["of"];
export type Picture = Icon | "egg-whole" | "egg-split" | "egg-folder" | "mixed" | "sample";
const [downloads, repositories, databases, builds, docker] = restoreGuides;
const restore = {
  notice: "이 프로그램은 복원을 직접 지원하지 않음",
  procedure: "저장한 곳에서 백업 파일을 내려받은 뒤, 아래에서 맞는 종류의 공식 절차에 따라 복원",
  steps: [
    { number: 1, heading: "백업 파일 내려받기", groups: [downloads] },
    { number: 2, heading: "종류에 맞게 복원", groups: [databases, repositories, builds, docker] },
  ],
};

type Illustration = [kind: "tab" | "copy" | "field" | "paste" | "button" | "pc", text: string];
export type Walkthrough = { intro: string; steps: { title: string; picture: Illustration[] }[] };

const hub = "모아서 볼 PC (본부)";
const computers: Walkthrough = {
  intro: "다른 PC와 연결해서 그 PC의 백업까지 이 화면에서 보고 관리하는 기능",
  steps: [
    { title: hub, picture: [["tab", "PC 연결"], ["copy", "연결 정보 복사"]] },
    { title: "연결할 PC (일꾼)", picture: [["tab", "PC 연결"], ["field", "본부 연결 정보"], ["paste", "붙여 넣기"], ["button", "연결"]] },
    { title: hub, picture: [["pc", "내 PC"], ["pc", "회사 PC"], ["pc", "서버 PC"]] },
  ],
};

type Topic = { walkthrough?: Walkthrough; icon: Icon; title: string; restore?: typeof restore; items: [picture: Picture, name: string, meaning?: string][] };

// Each row supplies its picture, searchable name and short meaning.
export const HELP: Topic[] = [
  { icon: "run", title: "처음 시작", items: [
    ["add", "백업 추가", "폴더나 서버 선택 → 백업 카드 생성"],
    ["settings", "설정", "백업 대상과 저장 위치, 주기 저장"],
    ["try", "백업 테스트", "서버 중지나 파일 저장 없이 단계별 점검"],
    ["run", "지금 백업", "예약과 별개로 한 번 실행"],
    ["power", "자동 시작", "대시보드 설정 → 시작, 중지 → PC와 함께 실행"],
  ] },
  { icon: "egg", title: "알", items: [
    ["egg-whole", "통 zip"],
    ["egg-split", "분할 zip"],
    ["egg-folder", "폴더"],
    ["mixed", "두 가지 색", "저장 위치마다 다른 파일 형식"],
    ["sample", "알 하나", "백업 하나 (누르면 날짜와 저장 위치)"],
    ["folder", "알 안의 그림과 글자", "저장 위치와 용량 (+숫자는 추가 위치 수)"],
    ["queue", "오른쪽 아래 숫자", "최신순 (1이 가장 최근)"],
    ["check", "왼쪽 아래 표시", "복원 테스트 ✓ 성공, × 실패"],
    ["egg", "NEW", "알은 24시간 내 최신 백업, 탭은 새 소식"],
    ["disk", "DISK FULL", "디스크 관리 탭의 공간 부족 경고"],
  ] },
  { icon: "cards", title: "백업 카드와 설정", items: [
    ["cards", "백업 카드", "이름은 카드 제목에서 변경, 설정은 카드 오른쪽"],
    ["queue", "자동 백업", "백업 주기 및 개수 → 요일 또는 며칠마다, 시작 시각"],
    ["settings", "백업 파일 최대 보관 개수", "초과 시 이 프로그램이 만든 오래된 백업부터 영구 삭제"],
    ["steps", "도커 백업", "같은 볼륨에 쓰는 컨테이너도 정지 후 재시작"],
    ["link", "구글 드라이브 다시 연결", "기존 연결을 공유한 백업에도 새 연결 적용"],
  ] },
  { icon: "folder", title: "저장소", items: [
    ["report", "백업 파일 탭", "파일별 보기 → 간략히 보기는 알만, 자세히 보기는 내용과 버튼까지"],
    ["disk", "백업 저장소", "백업 파일 저장"],
    ["copy", "복사 저장소", "복사본 추가 보관 (아래쪽에 다시 표시돼도 합계에는 한 번만 포함)"],
    ["egg", "알 끌기", "백업 파일 탭 → PC 또는 클라우드 복사 저장소로 복사 또는 이동"],
    ["open", "이동", "복사본과 원본이 일치할 때만 원본 삭제"],
    ["folder", "저장소 바로가기", "폴더 열기는 저장소가 있는 PC에서만 표시"],
  ] },
  { icon: "remove", title: "정리와 삭제", items: [
    ["remove", "카드 삭제", "카드만 휴지통으로 이동 (백업 파일 유지)"],
    ["egg", "파일 관리", "백업 파일 탭 → 카드마다 최신 몇 개만 보관"],
    ["search", "파일 관리 범위", "PC와 필터로 추린 목록 전체 (접힌 파일과 화면 아래 파일 포함)"],
    ["check", "삭제 확인", "파일 관리에서 다시 집계 (백업이 바뀌면 삭제 중단)"],
    ["settings", "기록 보관 기간 설정", "선택한 PC의 기록을 최근 몇 년만 보관"],
    ["log", "기록 지우기", "PC 선택, 검색, 필터와 무관하게 연결된 모든 PC 대상 (오프라인 제외)"],
    ["queue", "기록 남기기", "최근 몇 년 또는 모든 PC를 합쳐 최신 몇 개만 보관"],
    ["remove", "기록 삭제", "복구 불가 (백업 파일과 다른 화면의 백업 및 복원 테스트 집계 유지)"],
  ] },
  { icon: "restore", title: "복원 방법", items: [], restore },
  { icon: "pc", title: "여러 PC", items: [], walkthrough: computers },
  { icon: "bell", title: "알림과 로그인", items: [
    ["bell", "알림", "대시보드 설정 → 알림 → 메일, 슬랙 등으로 백업 결과 수신"],
    ["tell", "텔레그램 알림", "대화방 번호가 비면 저장할 때 봇에 마지막으로 메시지를 보낸 대화방 자동 선택"],
    ["pc", "로그인", "대시보드 설정 → 로그인 → 다른 PC나 폰에서도 열기"],
    ["settings", "비밀번호 바꾸기", "변경 후 다른 기기는 다시 로그인 필요"],
    ["check", "회원", "가입 승인과 회원별 권한"],
    ["link", "MCP 연결 명령어 복사", "클로드 코드 명령어 또는 코덱스 설정 (열쇠 포함)"],
  ] },
];
