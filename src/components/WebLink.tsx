import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import Steady from "./Steady";

// Opens the page where the value of a field is found.
export function Source({ url, of, word, onClick }: { url: string; of: string; word: string; onClick?: React.MouseEventHandler<HTMLAnchorElement> }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${of}: ${word}`} onClick={onClick}>{word}</a>;
}

// The web page that tells how to use `of`, and with `at` also the place where it is done.
export const HowTo = ({ of, url, at, word }: { of: string; url: string; at?: string; word?: string }) => (
  <p className={styles.guide}>
    {at && <><a href={at} target="_blank" rel="noopener noreferrer"><Sign of="open" />{word}</a> </>}<a href={url} target="_blank" rel="noopener noreferrer"><Sign of="open" /><Steady of={[`${of} 사용법 열기`, `${of} 도움말 열기`]} now={`${of} 도움말 열기`} /></a>
  </p>
);
