import { useEffect, useState } from "react";
import { language } from "@/i18n";
import { YEARS } from "@/lib/records";
import { FIXED as F } from "@/lib/fixed";
import { PAST_ROWS } from "@/lib/plan-sums";
import { HIGHEST, MOST } from "@/lib/limits";
import { Longest } from "./Limits";
import styles from "./Backups.module.css";
import { ask } from "./ask";
import { bytes, mostWord } from "./format";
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
  const [records, setRecords] = useState(""); // how many at most: the one that can be changed, on the page of the records
  useEffect(() => {
    let left = false;
    ask<{ max: number }>("/api/logs/keep").then(({ max }) => { if (!left) setRecords(mostWord(max, " 개")); }, (e: Error) => { if (!left) setRecords(e.message); });
    return () => { left = true; };
  }, []);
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
      ["백업 시각 확인 주기", "다음 백업 시각에 한 번"],
      ["대시보드를 켠 뒤 백업 시작 대기", span(F.quiet)],
      ["밀림으로 표시하는 시간", span(F.late)],
      ["오래된 백업 기준", "백업 주기보다 오래 성공 없음"],
    ]],
    ["화면", [
      ["진행 중에 보이는 아이콘", `${F.going}개`],
      ["최근 완료 최대", `${F.done}개`],
      ["복원 테스트 줄 최대", `${F.drills}개`],
      ["최근 백업과 백업 기록에서 한 쪽에 보이는 줄", `${PAST_ROWS}줄`],
      ["최근 백업 버튼에 세는 기간", span(F.recent)],
    ]],
    ["알림", [
      ["전송 실패 후 다시 보내기", F.notifyAgain.map(span).join(", ")],
      ["폰 연결 코드", span(F.pairCode)],
      ["폰 조회 응답 보관", span(F.relayRead)],
      ["폰 명령 응답 보관", span(F.relayDay)],
      ["폰 명령 번호 추가 보관", span(F.relayDay)],
      ["폰에 보내는 가상 PC", F.relayPcs + "대"],
      ["폰에 보내는 PC별 가상 카드", F.relayCards + "개"],
      ["폰 가상 상태 전송 간격", span(F.relayVirtual)],
      ["폰에 보내는 파일 작업", F.relayTransfers + "개"],
      ["폰 파일 작업 결과 보관", span(F.relayResult)],
      ["폰 내려받기 이용권", span(F.relayPass)],
      ["폰에서 보내는 파일 하나의 용량", bytes(F.sendFile)],
      ["폰에서 보내다 끊긴 파일 보관", span(F.sendWait)],
      ["폰 상태 새로고침 간격", span(F.relayRefresh)],
      ["폰 백업 진행 갱신 간격", span(F.relayProgress)],
      ["폰 백업 진행 조회 시간", new Intl.NumberFormat(language, { style: "unit", unit: "second", unitDisplay: "long" }).format(F.relayWatch / 1000)],
      ["폰 상태 변경 묶음", span(F.relayWait)],
      ["폰에 켜져 있음 알림 간격", span(F.relayAlive)],
      ["폰 연결 재시도", span(F.relayRetry)],
      ["폰 상태 한 조각", F.relayPart / 1000 + " KB"],
      ["폰 상태 전체", F.relayBatch / 1000000 + " MB"],
      ["폰 명령 크기", "< " + F.relayCommand / 1024 + " KiB"],
      ["다른 PC 연결 끊김 알림", span(F.pcGone)],
      ["구글 연결 끊김 예고", `${span(F.cutSoon)} 전`],
      ["가득 차는 날 예고", `${span(F.fullSoon * 86_400_000)} 전`],
    ]],
    ["백업 파일 보내기", [
      ["연결 끊긴 뒤 대기", span(F.ship)],
      ["받다 만 파일 삭제", span(F.shipLeft)],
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
      ["기록 최대 개수", records],
      ["개발 모드 가상 자료 보관", new Intl.NumberFormat(language, { style: "unit", unit: "hour", unitDisplay: "long" }).format(F.virtual / 3_600_000)],
      ["로그 파일 (data/logs)", span(F.logDays)],
      ["로그 파일 전체 용량", bytes(F.logs)],
      ["로그 파일 하나의 용량", bytes(F.logFile)],
      ["기록 탭을 새로 읽는 최소 간격", span(F.records)],
    ]],
    ["입력 최대값", [
      ["끝 폴더 단계", String(F.tailLevels)],
      ["끝 폴더 전체 길이", F.tailBytes + " B (UTF-8)"],
      ["백업 파일 보관 개수", String(HIGHEST.keep)],
      ["제외할 폴더 개수", String(HIGHEST.skip)],
      ["저장 위치 개수", String(HIGHEST.places)],
      ["기록 보관 햇수", `${YEARS}년`],
      ["백업 주기", span(MOST.days * 86_400_000)],
      ["복원 테스트 주기", span(MOST.drillDays * 86_400_000)],
      ["바뀐 파일만 백업의 전체 백업 주기", span(MOST.chainDays * 86_400_000)],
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
  return <><Longest />{groups.map(([name, rows]) => (
    <div key={name} className={styles.group}>
      <h3>{name}</h3>
      <dl className={look.rows}>{rows.map(([what, value]) => <div key={what}><dt>{what}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  ))}
  </>;
}
