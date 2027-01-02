import { filesIn, type Form, type Shape, wordOf } from "@/lib/file-kind";
import styles from "./Eggs.module.css";
import { PRE_NAME } from "@/lib/pre";
import type { Look } from "@/lib/types";
import Mark from "./Mark";

// What every egg on the page is drawn with. An egg stands for one backup file.
const MARKS = 3; // places in an egg, before the rest are only counted
export const EGG = "M0-17C9-17 13-3.5 13 4A13 12.5 0 0 1-13 4C-13-3.5-9-17 0-17Z";

// A stationary hit area covers the whole 36 by 40 slot, including the number.
export function EggTarget() {
  return <rect className={styles.target} x="-18" y="-21" width="36" height="40" fill="transparent" />;
}

// The shell. Its colour says what the file is and nothing else: whole, in parts or a folder. Of two kinds when the same backup lies in two ways at its places: then half of it in each.
export function Shell({ of = ["whole"] }: { of?: Shape[] }) {
  const [one, two] = new Set(of);
  return (
    <>
      <g className={styles.paint}>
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

// At the left, above the age: it can be neither moved nor copied now.
export const Lock = ({ over }: { over?: Look }) => ( // over: what stands below it, which needs a little room
  <g className={styles.lock} transform={over?.lock || over?.note ? "translate(-12.6 -7)" : "translate(-13.2 -4)"}>
    <circle r="4.9" />
    <path d="M-1.35-0.5V-1.4a1.35 1.35 0 0 1 2.7 0V-0.5" />
    <rect x="-2.3" y="-0.6" width="4.6" height="3.3" rx="0.8" />
  </g>
);

// At the upper right, a box with a lid: it lies in a permanent store, or there as well.
export const STORED = "영구 저장소에 있음";
export const Stored = () => (
  <g className={styles.stored} transform="translate(13 -11.5)">
    <circle r="5.2" />
    <rect x="-3.1" y="-2.7" width="6.2" height="1.8" rx="0.5" />
    <path d="M-2.6-0.4H2.6V2.2a0.6 0.6 0 0 1-0.6 0.6H-2A0.6 0.6 0 0 1-2.6 2.2ZM-0.9 0.5V1.2H0.9V0.5Z" fillRule="evenodd" />
  </g>
);

// At the left, between the sign for what cannot be moved and the age: somebody locked it, or else wrote a note on it.
// One from before a restore has a sign of its own, an arrow back.
export const Marked = ({ lock, note }: Look) => (note === PRE_NAME
  ? <g className={styles.before} data-mark="before" transform="translate(-13.4 2.500) scale(0.9)"><circle r="5.300" /><path d="M-2.400-1.600A2.700 2.700 0 1 1-2.500 1.300M-2.900-3.100V-1.200H-1" /></g>
  : lock
  ? <g className={styles.locked} data-mark="lock" transform="translate(-13.4 2.500) scale(0.9)"><circle r="4.900" /><path d="M-1.400-0.500V-1.500a1.400 1.400 0 0 1 2.800 0V-0.500" /><rect x="-2.400" y="-0.600" width="4.800" height="3.400" rx="0.800" /></g>
  : note ? <g className={styles.noted} data-mark="note" transform="translate(-13.4 2.500) scale(0.9)"><path d="M-4.200-4.200H4.200V1.500L1.500 4.200H-4.200Z" /><path data-line d="M-2.300-1.700H2.300M-2.300 0.700H0.500" /></g> : null);
export const LOCK = "잠긴 백업 파일";

// Small ones, for the words that say what a colour or a shape means.
export const Tiny = ({ of, broken }: { of?: Shape; broken?: boolean }) => <svg className={styles.tiny} viewBox="-15 -21.5 31 39.5" width="15" height="19" aria-hidden="true">{broken ? <Broken /> : <Shell of={[of ?? "whole"]} />}</svg>;

// What kind of file it is, in words, with the egg of its colour. Told for each place only where they differ.
export type Lies = { id: string; title: string; form: Form };
export function Kinds({ lies, big }: { lies: Lies[]; big?: boolean }) {
  const same = new Set(lies.map(({ form }) => wordOf(form))).size < 2;
  return <>{(same ? lies.slice(0, 1) : lies).map(({ id, title, form }) => <span key={id} className={styles.kind} data-big={big || undefined}><Tiny of={form.shape} />{wordOf(form)}{!same && <small>{title}</small>}</span>)}</>;
}
// What the first file is really called.
export const firstIn = (name: string, { shape }: Lies["form"]) => (shape === "split" ? `${name}.001` : name);
export const calledIn = (name: string, lies: Lies[]) => (new Set(lies.map(({ form }) => filesIn(name, form))).size === 1 ? filesIn(name, lies[0].form) : name);

// The marks of the places that have it, together in the middle of the egg.
export function Marks({ places }: { places: { id: string; drive?: React.ComponentProps<typeof Mark>["drive"] }[] }) {
  if (places.length < 2) return <Mark drive={places[0]?.drive} size={12} x={-6} y={-9.5} />;
  const shown = places.slice(0, places.length > MARKS ? MARKS - 1 : MARKS), more = places.length - shown.length, n = shown.length + Number(more > 0), wide = n > 2 ? 8 : 9.5;
  return <>{shown.map(({ id, drive }, i) => <Mark key={id} drive={drive} size={wide - 0.8} x={(i - n / 2) * wide + 0.4} y={-7.5} />)}{more > 0 && <text className={styles.size} x={(n / 2 - 0.5) * wide} y="-1">{`+${more}`}</text>}</>;
}
