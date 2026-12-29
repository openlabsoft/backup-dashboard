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
        <p>고르면 바로 바뀝니다.</p>
        <ul>
          <li>처음에는 이 컴퓨터의 언어로 나옵니다. 고른 언어는 이 브라우저만 기억합니다.</li>
          <li>아직 옮기지 않은 글은 영어로 나옵니다.</li>
          <li>알림의 언어는 알림 설정에서 따로 고릅니다.</li>
        </ul>
      </div>
    </div>
  );
}
