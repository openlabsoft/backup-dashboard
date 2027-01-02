import { useId, useRef, useState } from "react";
import type { DockPc } from "@/lib/drill-dock";
import { type DockLook, dockWhy } from "@/lib/drill-kinds";
import type { System } from "@/lib/types";
import { restoreText } from "@/lib/words";
import { copy } from "./copy";
import styles from "./DockGuide.module.css";
import { explain } from "./explain";
import { Sign } from "./Icon";
import Popup from "./Popup";

// How Docker gets onto a PC, as its makers write it: https://docs.docker.com/desktop/setup/install/windows-install/, mac-install/ and https://docs.docker.com/engine/install/linux-postinstall/ (read in January 2027).
const DOCS = "https://docs.docker.com/", FROM: Record<System | "any", string> = { windows: `${DOCS}desktop/setup/install/windows-install/`, mac: `${DOCS}desktop/setup/install/mac-install/`, linux: `${DOCS}engine/install/`, any: `${DOCS}get-started/get-docker/` };
const NAMES: Record<System, string> = { windows: "Windows", mac: "macOS", linux: "Linux" };
type Step = { title: string; say?: string; lines?: string[]; page?: true; bios?: true };
const OPEN: Step = { title: "도커 켜기", say: "Docker Desktop을 열고, 처음이면 약관에 동의" };
const SET_UP: Record<System | "any", Step[]> = {
  windows: [{ title: "바이오스에서 가상화 켜기", bios: true }, { title: "WSL 2 준비", say: "PowerShell을 관리자로 열어 실행. 끝나면 PC 다시 시작", lines: ["wsl --install", "wsl --update"] }, { title: "도커 데스크톱 설치", say: "받은 파일을 실행하고 WSL 2 사용을 선택", page: true }, OPEN],
  mac: [{ title: "도커 데스크톱 설치", say: "내 맥의 칩(Apple, Intel)에 맞는 파일을 받아 응용 프로그램 폴더로 끌기", page: true }, OPEN],
  linux: [{ title: "도커 엔진 설치", say: "내 배포판의 안내대로 설치", page: true }, { title: "도커 켜기", lines: ["sudo systemctl enable --now docker"] }, { title: "사용 권한 주기", say: "관리자와 같은 권한이 생김. 다시 로그인하고 대시보드도 다시 켜기", lines: ["sudo usermod -aG docker $USER"] }],
  any: [{ title: "도커 설치", say: "그 PC의 운영체제에 맞는 것을 설치", page: true }, { title: "도커 켜기" }],
};
const START: Record<System | "any", Step[]> = { windows: [{ title: "도커 켜기", say: "시작 메뉴에서 Docker Desktop 열기" }], mac: [{ title: "도커 켜기", say: "응용 프로그램에서 Docker 열기" }], linux: [{ title: "도커 켜기", lines: ["sudo systemctl start docker"] }], any: [{ title: "도커 켜기" }] };
const NEEDS: Partial<Record<System | "any", string>> = { windows: "Windows 10 22H2나 Windows 11 23H2 이상, 메모리 8GB 이상. Windows Server는 안 됨", mac: "최근 세 버전의 macOS, 메모리 4GB 이상" };

// What that looks like, drawn by ourselves: every maker has another screen, so these are only examples. The switch has another name on each kind of processor.
const BIOS: { name: string; rows: [string, string, true?][] }[] = [
  { name: "AMD 예시", rows: [["SMT Mode", "Auto"], ["SVM Mode", "Enabled", true], ["Core Boost", "Auto"]] },
  { name: "인텔 예시", rows: [["Hyper-Threading", "Auto"], ["Intel Virtualization Technology", "Enabled", true], ["Turbo Mode", "Auto"]] },
];
const Bios = () => <div className={styles.bios}>{BIOS.map(({ name, rows }) => (
  <figure key={name}>
    <figcaption>{name}</figcaption>
    <div data-keep dir="ltr" translate="no"><p><span>Main</span><b>Advanced</b><span>Boot</span></p>{rows.map(([what, how, here]) => <div key={what} data-here={here}><span>{what}</span><span>[{how}]</span></div>)}</div>
  </figure>
))}</div>;

function Line({ text }: { text: string }) {
  const id = useId();
  return <span className={styles.line}><code id={id} data-keep dir="ltr">{text}</code><button type="button" aria-label="복사" aria-describedby={id} onClick={(e) => { const on = e.currentTarget; void copy(text).then((done) => explain(on, done ? "복사 완료" : "복사 실패", 1500, undefined, !done)); }}><Sign of="copy" /></button></span>;
}

// What is to be done on a PC until its Docker can be used, in a popup. its: how it stands, none while it is asked; last: what it was before that.
export default function DockGuide({ pc: { name, system }, its, last, onLook, onClose }: { pc: DockPc; its?: DockLook; last?: DockLook; onLook: () => void; onClose: () => void }) {
  const [off, setOff] = useState(last?.state === "off"), look = its ?? last, good = look?.state === "ok", now = look?.state === "off"; // once it is there, only the start is left to do
  if ((look?.state === "off" || look?.state === "none") && off !== now) setOff(now);
  const kind = system ?? "any", steps = (off ? START : SET_UP)[kind], frame = useRef<HTMLDivElement>(null);
  return (
    <Popup broad title={off ? "도커 켜는 방법" : "도커 설치 방법"} sign="bring" onClose={onClose}><div ref={frame} className={styles.guide}>
      <div className={styles.head} aria-live="polite"><span><b data-keep>{name}</b>{system && <small data-keep>{NAMES[system]}</small>}</span><em data-good={good || undefined}>{its ? restoreText(dockWhy(its)) || "도커 사용 가능" : "확인 중"}</em></div>
      {good ? <div className={styles.good}><i><Sign of="check" /></i><b>도커 준비 완료</b><button type="button" onClick={() => frame.current?.closest("dialog")?.close()}>닫기</button></div> : <><ol>
        {steps.map(({ title, say, lines, page, bios }) => (
          <li key={title} data-bios={bios}>
            <b>{title}</b>
            {say && <p>{say}</p>}
            {bios && <Bios />}
            {lines?.map((text) => <Line key={text} text={text} />)}
            {page && <a href={FROM[kind]} target="_blank" rel="noopener noreferrer"><Sign of="bring" />공식 설치 페이지</a>}
          </li>
        ))}
        <li><b>다시 확인</b><p>{off ? "켜지는 데 1분쯤 걸릴 수 있음" : "준비되면 바로 표시"}</p><button type="button" onClick={onLook}><Sign of="restore" />{its ? "다시 확인" : "확인 중"}</button></li>
      </ol>
      {!off && kind !== "linux" && <dl>
        {NEEDS[kind] && <div><dt>필요한 것</dt><dd>{NEEDS[kind]}</dd></div>}
        <div><dt>도커 데스크톱 요금</dt><dd>개인과 작은 회사는 무료. 직원 250명 이상이거나 연 매출 1,000만 달러 이상인 회사와 정부 기관은 유료</dd></div>
      </dl>}</>}
    </div></Popup>
  );
}
