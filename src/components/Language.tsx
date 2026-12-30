import { choose, language } from "@/i18n";
import { LANGUAGES } from "@/i18n/languages";
import styles from "./Backups.module.css";

export default function Language() {
  return (
    <div className={styles.group}>
      <label>언어
        <select value={language} onChange={(e) => choose(e.target.value)}>
          {LANGUAGES.map(([id, name]) => <option key={id} value={id} lang={id}>{name}</option>)}
        </select>
      </label>
      <div className={styles.about}>
        <p>선택하면 바로 적용</p>
        <ul>
          <li>기본값은 이 컴퓨터의 언어. 선택한 언어는 이 브라우저에만 저장</li>
          <li>한국어, 영어, 일본어, 중국어는 모두 번역. 다른 언어는 주요 단어만 번역, 나머지 글은 영어로 표시</li>
          <li>알림 언어는 알림 설정에서 따로 선택</li>
        </ul>
      </div>
    </div>
  );
}
