import styles from "./Backups.module.css";
import { Sign } from "./Icon";

// Opens the page where the value of a field is found.
export function Source({ url, of, word = "받는 곳 열기", onClick }: { url: string; of: string; word?: string; onClick?: React.MouseEventHandler<HTMLAnchorElement> }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${of}: ${word}`} onClick={onClick}>{word}</a>;
}

// The web page that tells how to use `of`, and with `at` also the place where it is done.
export const HowTo = ({ of, url, at }: { of: string; url: string; at?: string }) => (
  <p className={styles.guide}>
    {at && <><a href={at} target="_blank" rel="noopener noreferrer"><Sign of="open" />받는 곳 열기</a> </>}<a href={url} target="_blank" rel="noopener noreferrer"><Sign of="open" />{`${of} 사용법 열기`}</a>
  </p>
);
