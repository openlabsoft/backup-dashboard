import type { FileKind } from "@/lib/types";
import styles from "./Eggs.module.css";
import Mark from "./Mark";

// What every egg on the page is drawn with. An egg stands for one backup file.
const MARKS = 3; // places in an egg, before the rest are only counted
export const EGG = "M0-17C9-17 13-3.5 13 4A13 12.5 0 0 1-13 4C-13-3.5-9-17 0-17Z";

// The shell, in the colour of the kind of file. Of two kinds when the same backup is kept in two ways: then half of it in each. `old`: pale.
export function Shell({ kinds = ["zip"], old }: { kinds?: FileKind[]; old?: boolean }) {
  const [one, two] = new Set(kinds);
  return (
    <>
      <g className={styles.paint} data-old={old || undefined}>
        <path className={styles.shell} data-egg={one} data-rim={two ? undefined : true} d={EGG} />
        {two && <path className={styles.half} data-egg={two} d="M12.2-2.2C12.75 0 13 2.2 13 4A13 12.5 0 0 1-11.3 9.9Z" />}
        {two && <path className={styles.rim} data-egg={one} data-rim d={EGG} />}
      </g>
      <path className={styles.shine} d="M-7-5C-6-9.5-4-12-1.5-13.2" />
    </>
  );
}

// A backup that failed: no file, only a cracked shell.
export const Broken = () => (
  <g className={styles.broken}>
    <path className={styles.whole} d={EGG} />
    <path data-rim d="M-12.8 1.1L-9.5-4 -5.5 1 -1-4 3.5 1 8-4 12.8 1.1C12.95 2.1 13 3.1 13 4A13 12.5 0 0 1-13 4C-13 3.1-12.95 2.1-12.8 1.1Z" />
    <path className={styles.hair} d="M3.5 1L5 5.5 3 9M-5.5 1L-7 5" />
    <path data-rim transform="translate(1.5 -4) rotate(11)" d="M-12.8 1.1C-11.5-7.5-7.5-17 0-17S11.5-7.5 12.8 1.1L8-4 3.5 1 -1-4 -5.5 1 -9.5-4Z" />
  </g>
);

// Small ones, for the words that say what a colour or a shape means.
export const Tiny = ({ kind, old, broken }: { kind?: FileKind; old?: boolean; broken?: boolean }) => <svg className={styles.tiny} viewBox="-15 -21.5 31 39.5" width="15" height="19" aria-hidden="true">{broken ? <Broken /> : <Shell kinds={[kind ?? "zip"]} old={old} />}</svg>;

// The marks of the places that have it, together in the middle of the egg.
export function Marks({ places }: { places: { id: string; drive?: React.ComponentProps<typeof Mark>["drive"] }[] }) {
  if (places.length < 2) return <Mark drive={places[0]?.drive} size={12} x={-6} y={-9.5} />;
  const shown = places.slice(0, places.length > MARKS ? MARKS - 1 : MARKS), more = places.length - shown.length, n = shown.length + Number(more > 0), wide = n > 2 ? 8 : 9.5;
  return <>{shown.map(({ id, drive }, i) => <Mark key={id} drive={drive} size={wide - 0.8} x={(i - n / 2) * wide + 0.4} y={-7.5} />)}{more > 0 && <text className={styles.size} x={(n / 2 - 0.5) * wide} y="-1">{`+${more}`}</text>}</>;
}
