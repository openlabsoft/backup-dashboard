import { useId } from "react";
import { copy } from "./copy";
import { explain } from "./explain";
import { GITHUB } from "./github";
import { Sign } from "./Icon";
import styles from "./InstallGuide.module.css";

// How to put a dashboard on another PC, for the dashboard and the explorer alike. The files and the address are those of README.md.
const ADDRESS = "http://localhost:3011";
// The start files take Node.js from this version on, and install what is missing.
const NEEDS = [["Node.js", "https://nodejs.org/en/download", "24 이상"], ["Git", "https://git-scm.com/downloads", ""]];
const STARTS = [["Windows", "start.bat"], ["macOS", "start.command"], ["Linux", "./start.sh"]];

// A text to be typed or opened on the other PC, with a button that copies it.
function Line({ name, text, shown = text, url, word = "복사", more }: { more?: string; name?: string; text: string; shown?: string; url?: string; word?: string }) {
  const id = useId();
  const take = async (on: HTMLButtonElement) => { const done = await copy(text); explain(on, done ? "복사 완료" : "복사 실패", 1500, undefined, !done); };
  return (
    <div className={styles.line}>
      {name && <b data-keep>{name}</b>}
      <code id={id} data-keep dir="ltr">{shown}</code>
      {more && <small>{more}</small>}
      <button type="button" aria-describedby={id} onClick={(e) => void take(e.currentTarget)}><Sign of="copy" />{word}</button>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" aria-describedby={id}><Sign of="open" />열기</a>}
    </div>
  );
}

export default function InstallGuide() {
  return (
    <ol className={styles.guide}>
      <li><h3>필수 프로그램</h3><div className={styles.lines}>{NEEDS.map(([name, url, more]) => <Line key={name} name={name} text={url} shown={url.slice(8)} url={url} word="주소 복사" more={more} />)}</div><p>없으면 처음 켤 때 자동 설치. 허용이나 비밀번호를 물을 수 있음</p></li>
      <li><h3>깃허브에서 프로그램 받기</h3><Line text={GITHUB} shown={GITHUB.slice(8)} url={GITHUB} word="주소 복사" /></li>
      <li><h3>받은 폴더에서 실행</h3><div className={styles.lines}>{STARTS.map(([name, file]) => <Line key={name} name={name} text={file} />)}</div></li>
      <li><h3>설치한 PC에서 열기</h3><Line text={ADDRESS} word="주소 복사" /></li>
      <li><h3>이 대시보드와 연결</h3><p>이 대시보드의 PC 연결에서 연결 정보 복사</p><p>설치한 PC의 PC 연결에서 일꾼 칸에 붙여 넣고 연결</p></li>
    </ol>
  );
}
