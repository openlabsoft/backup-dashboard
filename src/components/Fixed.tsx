import { language } from "@/i18n";
import { YEARS } from "@/lib/records";
import { FIXED as F } from "@/lib/fixed";
import { HIGHEST, MOST, START } from "@/lib/limits";
import { Longest } from "./Limits";
import styles from "./Backups.module.css";
import { bytes } from "./format";
import look from "./Fixed.module.css";

const UNITS = [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000], ["second", 1000]] as const;
// In the biggest unit that fits: 2시간, 90초.
export const span = (ms: number) => {
  const [unit, one] = UNITS.find(([, one]) => ms % one === 0)!;
  return new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "long" }).format(ms / one);
};
const share = (n: number) => new Intl.NumberFormat(language, { style: "percent" }).format(n);

// Everything that is set in the program and cannot be changed on the page, with the very values it works with.
export default function Fixed() {
  const groups: [string, [string, string][]][] = [
    ["기다리는 최대 시간", [

      ["퍼포스, Gitea 서비스 켜짐과 꺼짐", span(F.service)],
      ["도커, SSH 서버 켜짐", span(F.away)],
      ["압축할 파일을 다른 프로그램이 사용 중", span(F.held)],
    ]],
    ["클라우드", [
      ["업로드 진행이 없을 때 중단", span(F.stuck)],
      ["백업 파일 하나 내려받기 최대 시간", span(F.reading)],
      ["구글, 카카오톡 로그인 대기", span(F.signIn)],
      ["원드라이브, 드롭박스 로그인 대기", span(F.signInCode)],
    ]],
    ["백업 일정", [
      ["백업 시각 확인 주기", span(F.tick)],
      ["대시보드를 켠 뒤 백업 시작 대기", span(F.quiet)],
      ["밀림으로 표시하는 시간", span(F.late)],
      ["오래된 백업 기준", "백업 주기보다 오래 성공 없음"],
    ]],
    ["화면", [
      ["진행 중에 보이는 아이콘", `${F.going}개`],
      ["최근 완료에 보이는 아이콘", `${F.done}개`],
      ["최근 백업, 백업 기록에서 하루에 한 번에 보이는 줄", `${F.lines}줄`],
      ["최근 백업 버튼에 세는 기간", span(F.recent)],
    ]],
    ["알림", [
      ["전송 실패 후 다시 보내기", F.notifyAgain.map(span).join(", ")],
      ["다른 PC 연결 끊김 알림", span(F.pcGone)],
      ["구글 연결 끊김 예고", `${span(F.cutSoon)} 전`],
    ]],
    ["용량", [
      ["필요한 용량에 더하는 여유", share(F.spare)],
      ["같은 디스크나 계정에 저장하는 백업", "필요한 용량을 합쳐서 계산. 자동 백업이 꺼진 것은 제외"],
      ["백업 기록이 없을 때 용량 부족 기준", `남은 용량 ${share(F.little)} 미만`],
      ["폴더의 남은 용량 확인 주기", span(F.disk)],
      ["클라우드의 남은 용량 확인 주기", span(F.cloud)],
      ["원본 크기 확인 주기", span(F.original)],
    ]],
    ["로그인, 회원", [
      ["회원", `${F.members}명`],
      ["한 사람의 API 키", `${F.keys}개`],
      ["비밀번호 최소 글자 수", String(F.password)],
      ["비밀번호를 틀릴 수 있는 횟수", String(F.tries)],
      ["횟수를 넘은 뒤 대기", span(F.rest)],
      ["로그인 유지", span(F.stay)],
    ]],
    ["보관", [
      ["휴지통", `${F.trash}개`],
      ["로그 파일 (data/logs)", span(F.logDays)],
      ["로그 파일 전체 용량", bytes(F.logs)],
      ["로그 파일 하나의 용량", bytes(F.logFile)],
      ["기록 탭을 새로 읽는 최소 간격", span(F.records)],
    ]],
    ["입력 최대값", [
      ["백업 파일 보관 개수", String(HIGHEST.keep)],
      ["제외할 폴더 개수", String(HIGHEST.skip)],
      ["저장 위치 개수", String(HIGHEST.places)],
      ["기록 보관 햇수", `${YEARS}년`],
      ["백업 주기", span(MOST.days * 86_400_000)],
      ["복원 훈련 주기", span(MOST.drillDays * 86_400_000)],
      ["다시 할 간격", span(MOST.retryMinutes * 60_000)],
      ["지운 파일 보관 기간", span(MOST.goneDays * 86_400_000)],
      ["압축 파일 하나당 용량", `${MOST.splitGb}GB`],
    ]],
    ["그 밖", [
      ["새 버전 확인 주기", span(F.version)],
      ["새 버전 확인 로그인 재시도 간격", span(F.versionAgain)],
      ["깃, SVN 폴더를 찾는 깊이", `${F.repoDeep}단계`],
      ["SVN 저장소를 찾는 깊이", `${F.svnDeep}단계`],
    ]],
  ];
  const own = [
    "보관 개수를 넘은 오래된 백업 파일은 휴지통 없이 삭제. 이 프로그램이 만든 파일만",
    "휴지통이 가득 차면 가장 오래된 것부터 삭제",
    "기록 탭의 기록은 처음 값에서는 지우지 않음. 보관 햇수를 정하면 하루 한 번 정리. 휴지통에서 완전히 삭제한 백업은 그 백업의 백업 기록도 함께 삭제",
    "같은 백업이 진행 중일 때 온 백업 시각은 건너뜀",
    "백업하려고 정지한 서버는 실패, 취소, 대시보드가 꺼진 뒤에도 다시 켬",
    "도커: 같은 저장 공간을 쓰는 다른 컨테이너도 함께 정지하고 다시 켬",
    "원본이나 저장 위치를 바꾸면 전에 남은 백업 상태를 지우고 새로 시작",
    "구글을 새로 연결하면 같은 연결을 쓰던 다른 백업도 새 연결로 바뀜",
    "카카오톡 연결은 끊기기 전에 자동 연장",
    "처음 설치할 때 자동 시작과 다른 기기에서 열기가 켜진 상태",
    `새 백업의 처음 값: 보관 ${START.keep}개, 시작 ${START.time}, 다시 할 간격 ${span(START.retryMinutes * 60_000)}`,
    "새 버전 확인은 웹페이지가 열려 있을 때만",
    "보이지 않는 화면의 움직임은 멈춤",
    "탭의 NEW: 이 브라우저에서 마지막으로 본 뒤의 새 소식. 직접 한 일과 처음 열기 전의 일은 제외",
    "탭의 NEW: 컴퓨터 연결 끊김은 1분 넘게 이어질 때, 같은 이유로 이어지는 실패는 하루 한 번",
    "탭의 DISK FULL: 공간이 부족한 곳이 있는 동안 계속",
    "복원 훈련: 최신 백업 파일을 먼저 찾은 저장 위치 한 곳에서 풀어 보고, 확인 뒤 바로 삭제",
    "복원 훈련: 한 번에 하나씩만 진행. 백업이 모두 끝난 뒤 시작",
    "복원 훈련: 같은 백업이 시작되거나 버전업, 중지를 하면 멈추고 다음 백업 뒤에 다시 함",
    "복원 훈련: 실패하면 정한 날수와 상관없이 다음 백업 뒤에 다시 함. 백업 최대 시간을 넘으면 중단",
  ];
  return <><Longest />{groups.map(([name, rows]) => (
    <div key={name} className={styles.group}>
      <h3>{name}</h3>
      <dl className={look.rows}>{rows.map(([what, value]) => <div key={what}><dt>{what}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  ))}
    <div className={styles.group}>
      <h3>프로그램이 알아서 하는 일</h3>
      <ul className={look.own}>{own.map((line) => <li key={line}>{line}</li>)}</ul>
    </div>
  </>;
}
