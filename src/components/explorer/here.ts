import { useState, useSyncExternalStore } from "react";
import { realOf, storeIn, zipOf } from "@/lib/explore-path";
import { type Spot, spotLink } from "./link";
import type { Pane } from "./pane";

// Which one line of the folders at the left stands for the place that is open. The same folder can be a favourite, a store and a folder of a disk: it is marked where the user came in.

// A disk, a store or a chosen folder: what folders are unfolded from. group: the line that holds it together with others.
// over: the line that it stands below, where that is another one's.
export type Root = { key: string; pc: string; path: string; group?: string; over?: Root };
// A line that is drawn now. root: whose folders it belongs to; group: it only holds roots together.
type Line = { level: number; root?: string; spot?: Spot; group?: string };
// The folders above the open one. They are unfolded once, whenever another place is come to: what is folded after that stays so.
export type Trail = { key: string; root: string; at: string; above: ReadonlySet<string> };
export type Mark = { line: string; exact: boolean };
type Came = { link: string; spot: Spot; root?: string; line?: string }; // line: of a favourite, which has no folders below it

const isCloud = (path: string) => path.startsWith("cloud:");
// A zip that is opened like a folder has no line: it is the folder that it lies in. In Google Drive only the store is told by the path, and the way tells the rest.
function lies(path: string) {
  const zip = zipOf(path)?.zip;
  if (zip === undefined) return path;
  const cut = isCloud(zip) ? zip.indexOf("|") : 0, top = cut < 0 ? "" : zip.slice(0, Math.max(zip.lastIndexOf("/"), zip.lastIndexOf("\\"), cut - 1) + 1); // with the mark at its end, which a disk needs
  return isCloud(zip) ? top || zip : top.length > 1 && !/[|:][\\/]$/.test(top) ? top.slice(0, -1) : top;
}
export const plain = (path: string) => { const real = realOf(lies(path)); return isCloud(real) ? real : real.toLowerCase().replace(/(?<=[^\\/:])[\\/]+$/, ""); };
function holds(top: string, path: string) {
  const one = storeIn(top), other = storeIn(lies(path)), a = plain(top), b = plain(path);
  if (one && other && one !== other) return false;
  return b === a || (b.startsWith(a) && (/[\\/|]$/.test(a) || /[\\/|]/.test(b[a.length]!)));
}

export function makeLines() {
  const all = new Map<string, Line>(), heard = new Set<() => void>();
  let turn = 0;
  const tell = () => { turn++; for (const one of heard) one(); };
  return {
    all,
    add(id: string, line: Line) { all.set(id, line); tell(); return () => { all.delete(id); tell(); }; },
    hear: (one: () => void) => { heard.add(one); return () => void heard.delete(one); },
    turn: () => turn,
  };
}
export type Lines = ReturnType<typeof makeLines>;

// The nearest root that holds a folder, a store before the disk that it lies on.
const nearest = (roots: Root[], spot: Spot & { kind: "folder" }) => roots.filter((one) => one.pc === spot.pc && holds(one.path, spot.path))
  .sort((a, b) => plain(b.path).length - plain(a.path).length || Number(storeIn(b.path) === storeIn(spot.path)) - Number(storeIn(a.path) === storeIn(spot.path)) || Number(!!b.group) - Number(!!a.group))[0];
// One step up, down or further below, and not a jump to somewhere else.
const near = (a: Spot, b: Spot) => a.kind === "folder" && b.kind === "folder" && a.pc === b.pc && (isCloud(a.path) || holds(a.path, b.path) || holds(b.path, a.path));

// nth: the half that is meant, for each has its own way in.
export function useHere({ spot, page, problem }: Pane, nth: number, roots: Root[]) {
  const [lines] = useState(makeLines), [came, setCame] = useState<Record<number, Came>>({}), [last, setLast] = useState<Mark>();
  useSyncExternalStore(lines.hear, lines.turn);
  const link = spotLink(spot), was = came[nth], same = was?.link === link;
  const pin = same && was.line && lines.all.has(was.line) ? was.line : undefined;
  let root: Root | undefined;
  if (spot.kind === "folder" && !pin) {
    const kept = was && (same || near(was.spot, spot)) ? roots.find((one) => one.key === was.root) : undefined;
    root = kept && kept.pc === spot.pc && holds(kept.path, spot.path) ? kept : nearest(roots, spot);
  }
  if (!pin && (!same || was.root !== root?.key)) setCame({ ...came, [nth]: { link, spot, root: root?.key } });

  const at = spot.kind === "folder" ? plain(spot.path) : "", way = page?.way.map((one) => plain(one.path)), above = new Set(way?.filter((one) => one !== at));
  const trail: Trail | undefined = root && way ? { key: JSON.stringify([link, root.key, ...above]), root: root.key, at, above } : undefined;
  const find = (fits: (line: Line) => boolean) => [...lines.all].filter(([, line]) => fits(line)).sort(([, a], [, b]) => b.level - a.level)[0];
  function look(): Mark | undefined {
    if (pin) return { line: pin, exact: true };
    if (spot.kind !== "folder") { const line = find((one) => !!one.spot && spotLink(one.spot) === link); return line && { line: line[0], exact: true }; }
    const its = root && find((one) => one.root === root.key && one.spot?.kind === "folder" && (plain(one.spot.path) === at || (way ? above.has(plain(one.spot.path)) : holds(one.spot.path, spot.path))));
    if (its) return { line: its[0], exact: its[1].spot?.kind === "folder" && plain(its[1].spot.path) === at };
    const { over } = root ?? {}, holder = over && find((one) => one.root === over.key && one.spot?.kind === "folder" && plain(one.spot.path) === plain(over.path));
    if (holder) return { line: holder[0], exact: false };
    // Folded away: the group, and when that is not seen either, the PC.
    const held = (root?.group && find((one) => one.group === root.group)) || find((one) => one.spot?.kind === "pc" && one.spot.pc === spot.pc);
    return held && { line: held[0], exact: false };
  }
  const seen = look(), mark = seen && !seen.exact && !way && !problem && last && lines.all.has(last.line) ? last : seen; // until it is read the mark stays where it was
  if (mark?.line !== last?.line || mark?.exact !== last?.exact) setLast(mark);
  const press = (line: string, to: Spot, of?: string) => setCame({ ...came, [nth]: { link: spotLink(to), spot: to, root: of, line: to.kind === "folder" && !of ? line : undefined } });
  return { lines, mark, trail, press };
}
