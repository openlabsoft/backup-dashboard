import type { ComponentProps } from "react";
import { restoreGuides } from "./RestoreLinks";
import { inDocker } from "@/lib/drill-kinds";
import type { Sign } from "./Icon";

type Icon = ComponentProps<typeof Sign>["of"];
export type Picture = Icon | "egg-whole" | "egg-split" | "egg-folder" | "egg-inside";
const [downloads, repositories, databases, builds, docker] = restoreGuides;
// Where the backup files lie. Only the help shows these addresses, as they are.
const PAGES: Record<string, string> = {
  google: "https://drive.google.com",
  onedrive: "https://onedrive.live.com",
  dropbox: "https://www.dropbox.com/home",
  aws: "https://console.aws.amazon.com/s3",
  naver: "https://console.ncloud.com",
  b2: "https://secure.backblaze.com/b2_buckets.htm",
  wasabi: "https://console.wasabisys.com",
  r2: "https://dash.cloudflare.com",
  azure: "https://portal.azure.com",
};
const restore = {
  docker: {
    title: "도커 복원",
    about: "\"도커 복원 지원\"이 붙은 종류는 \"복원 테스트\" 탭에서 도커로 바로 복원해 볼 수 있습니다.",
    kinds: [databases, repositories, builds, docker].flatMap(({ links }) => links).filter(({ key }) => inDocker(key)).map(({ key, name }) => ({ key, name })),
    needs: "도커가 켜져 있는 PC가 필요합니다.",
    order: ["\"복원 테스트\" 탭 열기", "\"백업 카드\" 고르기", "\"도커에 설치하고 직접 복원\" 고르기", "\"테스트 시작\" 누르기"],
    after: "도커에 만든 것은 테스트가 끝나면 모두 삭제합니다.",
  },
  title: "수동 복원 방법",
  procedure: "저장한 곳에서 백업 파일을 내려받은 뒤, 아래의 알맞은 방법으로 복원합니다.",
  steps: [
    { number: 1, heading: "백업 파일 내려받는 곳", groups: [{ ...downloads, links: downloads.links.map((one) => ({ ...one, href: PAGES[one.key] })) }] },
    { number: 2, heading: "백업 종류별 복원 방법", groups: [databases, repositories, builds, docker] },
  ],
};

type Topic = { intro?: string; icon: Icon; title: string; restore?: typeof restore; items: [picture: Picture, name: string, meaning?: string][] };

// Each row supplies its picture, searchable name and short meaning.
export const HELP: Topic[] = [
  { icon: "egg", title: "알", intro: "알 하나가 백업 파일 하나입니다.", items: [
    ["egg-whole", "통 zip"],
    ["egg-split", "분할 zip"],
    ["egg-folder", "폴더"],
    ["egg-inside", "알 안의 그림과 글자", "저장한 곳과 용량"],
    ["queue", "오른쪽 아래 숫자", "1이 가장 최근 백업입니다."],
    ["check", "오른쪽 가운데 표시", "복원 테스트가 성공했는지 실패했는지 보여 줍니다."],
    ["egg", "NEW", "24시간 안에 만든 백업입니다."],
  ] },
  { icon: "cards", title: "백업 카드", items: [
    ["cards", "백업 카드", "백업할 것 하나를 맡는 카드입니다. 무엇을, 언제, 어디에 백업할지 정해 두면 그대로 자동으로 백업합니다."],
    ["remove", "휴지통", "백업 카드를 휴지통으로 옮겨도 이미 백업한 파일은 그대로 남습니다."],
    ["link", "AI 에이전트", "설정할 것이 많아 복잡하면 AI 에이전트(클로드, 코덱스)의 도움을 받는 것이 편합니다. 대시보드 설정의 MCP에서 연결할 수 있습니다."],
  ] },
  { icon: "folder", title: "저장소", items: [
    ["disk", "백업 저장소", "백업 파일이 처음 저장되는 곳입니다."],
    ["copy", "영구 저장소", "개별 영구 저장소 추가로 이 카드 전용 폴더나 클라우드를 설정하고, 공용 영구 저장소 추가로 등록된 공용 저장소를 고릅니다. 백업 이름의 하위 폴더에 복사하며 복사본은 자동으로 지워지지 않습니다."],
  ] },
  { icon: "restore", title: "복원 방법", items: [], restore },
  { icon: "pc", title: "여러 PC", intro: "다른 PC와 연결해서 그 PC의 백업까지 이 화면에서 보고 관리하는 기능입니다.", items: [
    ["pc", "본부", "연결된 PC들을 모아서 보고 관리하는 PC입니다."],
    ["link", "일꾼", "본부에 연결되어 관리받는 PC입니다."],
    ["copy", "PC 연결 방법", "본부에서 연결 정보를 복사하고, 일꾼의 본부 연결 정보 칸에 붙여 넣은 뒤 연결을 누르면 됩니다."],
  ] },
  { icon: "bell", title: "알림", items: [
    ["bell", "알림", "백업이 성공하거나 실패하면 결과를 보내 주는 기능입니다."],
    ["tell", "받을 수 있는 곳", "메일, 카카오톡, 슬랙, 디스코드, 텔레그램, 팀즈, 웹훅입니다."],
    ["settings", "알림 켜는 방법", "대시보드 설정의 알림에서 받을 곳을 고르고 저장합니다. 시험으로 보내기를 누르면 잘 오는지 확인할 수 있습니다."],
  ] },
  { icon: "check", title: "로그인", items: [
    ["settings", "관리자 로그인", "대시보드를 실행하는 PC에서 처음 등록한 계정입니다. 모든 기능을 쓰고 게스트를 승인할 수 있습니다."],
    ["check", "게스트 로그인", "회원 가입 뒤 관리자가 승인해야 쓸 수 있습니다. 권한은 관리자가 정한 만큼(보기만, 설정까지, 삭제까지)입니다."],
  ] },
];
