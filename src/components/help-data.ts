import type { ComponentProps } from "react";
import { restoreGuides } from "./RestoreLinks";
import type { Sign } from "./Icon";

type Icon = ComponentProps<typeof Sign>["of"];
export type Picture = Icon | "egg-whole" | "egg-split" | "egg-folder";
const [downloads, repositories, databases, builds, docker] = restoreGuides;
const restore = {
  notice: "이 프로그램은 복원을 직접 지원하지 않음",
  procedure: "저장한 곳에서 백업 파일을 내려받은 뒤, 아래에서 맞는 종류의 공식 절차에 따라 복원",
  steps: [
    { number: 1, heading: "백업 파일 내려받기", groups: [downloads] },
    { number: 2, heading: "종류에 맞게 복원", groups: [databases, repositories, builds, docker] },
  ],
};

type Topic = { intro?: string; icon: Icon; title: string; restore?: typeof restore; items: [picture: Picture, name: string, meaning?: string][] };

// Each row supplies its picture, searchable name and short meaning.
export const HELP: Topic[] = [
  { icon: "egg", title: "알", intro: "알 하나가 백업 파일 하나", items: [
    ["egg-whole", "통 zip"],
    ["egg-split", "분할 zip"],
    ["egg-folder", "폴더"],
    ["folder", "알 안의 그림과 글자", "저장한 곳과 용량"],
    ["queue", "오른쪽 아래 숫자", "1이 가장 최근"],
    ["check", "왼쪽 아래 표시", "복원 테스트 성공 또는 실패"],
    ["egg", "NEW", "24시간 안에 만든 백업"],
  ] },
  { icon: "cards", title: "백업 카드", intro: "백업할 것 하나마다 카드 하나", items: [
    ["run", "지금 백업", "일정과 상관없이 바로 한 번 백업"],
    ["try", "백업 테스트", "저장하지 않고 문제없이 되는지 확인"],
    ["remove", "삭제", "카드만 휴지통으로, 백업 파일은 남음"],
  ] },
  { icon: "settings", title: "설정", intro: "백업 카드마다 따로 정하는 것", items: [
    ["folder", "백업 대상", "백업할 폴더나 서버"],
    ["disk", "백업 파일 저장 위치", "백업 파일을 둘 곳, 여러 곳 가능"],
    ["queue", "백업 주기", "몇 시에 무슨 요일이나 며칠마다"],
    ["settings", "백업 파일 최대 보관 개수", "넘으면 오래된 백업부터 삭제"],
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
  { icon: "pc", title: "여러 PC", intro: "다른 PC와 연결해서 그 PC의 백업까지 이 화면에서 보고 관리하는 기능", items: [
    ["pc", "본부", "연결된 PC들을 모아서 보고 관리하는 PC"],
    ["link", "일꾼", "본부에 연결되어 관리받는 PC"],
    ["copy", "PC 연결 방법", "본부에서 연결 정보 복사, 일꾼의 본부 연결 정보 칸에 붙여 넣고 연결"],
  ] },
  { icon: "bell", title: "알림", items: [
    ["bell", "알림", "백업이 성공하거나 실패하면 결과를 보내 주는 기능"],
    ["tell", "받을 수 있는 곳", "메일, 카카오톡, 슬랙, 디스코드, 텔레그램, 팀즈, 웹훅"],
    ["settings", "알림 켜는 방법", "대시보드 설정의 알림에서 받을 곳 선택, 저장, 시험으로 보내기로 확인"],
  ] },
  { icon: "check", title: "로그인", items: [
    ["settings", "관리자 로그인", "대시보드를 실행하는 PC에서 처음 등록한 계정, 모든 기능 사용과 게스트 승인"],
    ["check", "게스트 로그인", "회원 가입 뒤 관리자가 승인해야 사용 가능, 권한은 관리자가 정한 만큼(보기만, 설정까지, 삭제까지)"],
  ] },
];
