import { language, tr } from "@/i18n";
import styles from "./Wave.module.css";

// Scripts whose letters stand by themselves. All others are joined or built into one another and move as a whole.
const APART = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hebrew}\p{Script=Armenian}\p{Script=Georgian}\p{Script=Ethiopic}\p{Script=Thai}\p{Script=Common}\p{Script=Inherited}]+$/u;
const lettersOf = (word: string) => (APART.test(word) && "Segmenter" in Intl ? [...new Intl.Segmenter(language, { granularity: "grapheme" }).segment(word)].map((one) => one.segment) : [word]);

// The word of a badge as a small wave. The word itself stays in its place, unseen: it gives the room and is what is read out. Its letters lie over it.
// --at: where in the badge a letter is, from 0 to 1. It is up when the light of the badge comes by.
export default function Wave({ text }: { text: string }) {
  const shown = tr(text), words = shown.split(" ").map((word) => (APART.test(shown) ? lettersOf(word) : [word])), many = APART.test(shown) ? words.flat().length : 1;
  const from = words.map((_, i) => words.slice(0, i).flat().length);
  return <>
    <i className={styles.light} aria-hidden="true" />
    <span className={styles.wave}>
      <span>{shown}</span>
      <span className={styles.letters} aria-hidden="true">{many === 1 ? <i>{shown}</i> : words.map((letters, w) => <span key={w}>{w > 0 && " "}<b>{letters.map((letter, i) => <i key={i} style={{ "--at": (0.28 + (0.64 * (from[w] + i + 0.5)) / many).toFixed(3) } as React.CSSProperties}>{letter}</i>)}</b></span>)}</span>
    </span>
  </>;
}
