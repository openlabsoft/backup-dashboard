import type { Job } from "./types";

// Backups that hold only the files that changed, and which of the earlier ones they need. Pure: also for the page. See work/changed-only.md.
export const MARK = ".changed"; // at the end of the first part of the name
export const INSIDE = "_backup-dashboard"; // the folder in such a zip with the list of all files of that day
export const LIST = `${INSIDE}/files.tsv`;
export const NOTE = "backup-dashboard:"; // in the comment of the zip, before its id

// One backup, wherever it was saved. names: one for each place, as they are finished in other seconds. needs: the ids of the others that hold files of it. bad: those of the names that turned out to be broken.
export type Link = { id: string; at: string; key: string; full: boolean; rootAt: string; needs: string[]; names: string[]; bad?: string[]; files: number; changed: number; gone: number; whole: number; size: number };

export const isChanged = (name: string) => /\.changed-\d{8}-\d{6}(\.zip(\.age)?(\.\d{3})?)?$/.test(name);
const stampOf = (name: string) => /\d{8}-\d{6}(?=(\.zip(\.age)?(\.\d{3})?)?$)/.exec(name)?.[0] ?? "";

type Kind = Pick<Job, "type" | "method">;
// Why a card cannot have them; nothing when it can.
export const noChain = ({ type, method }: Kind) => (type !== "folder" ? "서버와 데이터베이스는 공식 백업 그대로 전체 저장" : method !== "zip" ? "압축 백업에서만 가능" : "");
export const chained = (job: Kind & Pick<Job, "chain">) => !!job.chain && !noChain(job);

// What one of them needs among the names that are there. lost: what is not there any more or is broken, by a name where one is known. Undefined: it is not known what it needs.
export function needsAt(name: string, there: Iterable<string>, links: Link[]): { names: string[]; lost: string[] } | undefined {
  if (!isChanged(name)) return { names: [], lost: links.some((l) => l.bad?.includes(name)) ? [name] : [] };
  const mine = links.find((l) => l.names.includes(name));
  if (!mine) return undefined;
  const all = new Set(there), names: string[] = [], lost: string[] = mine.bad?.includes(name) ? [name] : [];
  for (const id of mine.needs) {
    const one = links.find((l) => l.id === id), its = one?.names.find((n) => all.has(n) && !one.bad?.includes(n));
    if (its) names.push(its); else lost.push(one?.names[0] ?? id);
  }
  return { names, lost };
}

// Which of those that are there need this one. Of one that nobody knows anything about it is taken for granted when it is newer.
export const neededBy = (name: string, there: Iterable<string>, links: Link[]): string[] => {
  const id = links.find((l) => l.names.includes(name))?.id, all = [...there];
  return all.filter((other) => {
    if (other === name || !isChanged(other)) return false;
    const link = links.find((l) => l.names.includes(other));
    return link ? !!id && link.needs.includes(id) : stampOf(other) > stampOf(name);
  });
};
export const NEEDED = (n: number, move = false) => (move ? `뒤의 백업 ${n}개에 필요해 이동 불가` : `뒤의 백업 ${n}개에 필요해 삭제 불가`);
export const NO_MOVE = "바뀐 파일만 있는 백업이라 이동과 복사 불가";

// What may go so that `keep` stay that can be restored, the newest first. items: the newest first; good: it is whole. Nothing when one that stays needs who knows what.
// locked: they stay whatever happens, and are not counted for that.
export function outOf(items: { name: string; good: boolean }[], keep: number, links: Link[], locked: Pick<Set<string>, "has"> = new Set<string>()): string[] {
  const there = items.filter((i) => i.good).map((i) => i.name), stays = new Set<string>();
  let n = 0;
  for (const { name, good } of [...items.filter((i) => locked.has(i.name)), ...items.filter((i) => !locked.has(i.name))]) {
    if (n >= keep) break;
    // Also what is only there for another one goes on being a day that can be restored, with what it needs itself.
    const todo = [name];
    for (const one of todo) {
      if (stays.has(one)) continue;
      stays.add(one);
      const needs = needsAt(one, there, links);
      if (!needs) return [];
      todo.push(...needs.names, ...needs.lost.filter((n) => items.some((i) => i.name === n))); // one that looks broken may be whole again later
    }
    if (good && !locked.has(name) && !needsAt(name, there, links)!.lost.length) n++;
  }
  return n < keep ? [] : items.filter((i) => !stays.has(i.name)).map((i) => i.name);
}

// ---- The list of all files of one day
export type Item = { path: string; folder?: true; need: string; size: number; mtime: number; ctime: number; crc: number };
const wrap = (s: string) => s.replace(/[\\\t\n\r]/g, (c) => ({ "\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r" })[c]!);
const plain = (s: string) => s.replace(/\\(.)/g, (_, c: string) => ({ t: "\t", n: "\n", r: "\r" })[c] ?? c);

export function write(id: string, at: string, needs: { id: string; at: string }[], items: Iterable<Item>): string {
  const order = new Map([id, ...needs.map((n) => n.id)].map((one, i) => [one, i]));
  const lines = ["backup-dashboard\t1", ...[{ id, at }, ...needs].map((n, i) => `need\t${i}\t${n.id}\t${n.at}`)];
  for (const { path, folder, need, size, mtime, ctime, crc } of items) lines.push(folder ? `D\t${wrap(path)}` : `F\t${order.get(need)}\t${size}\t${mtime}\t${ctime}\t${crc.toString(16).padStart(8, "0")}\t${wrap(path)}`);
  return `${lines.join("\n")}\n`;
}
export function readList(text: string): { id: string; needs: { id: string; at: string }[]; items: Item[] } {
  const needs: { id: string; at: string }[] = [], items: Item[] = [];
  const [head, ...lines] = text.split("\n");
  if (head !== "backup-dashboard\t1") throw new Error("압축 파일이 깨짐");
  for (const line of lines) {
    const [kind, a, b, c, d, e, f] = line.split("\t");
    if (kind === "need") needs[Number(a)] = { id: b, at: c };
    else if (kind === "D") items.push({ path: plain(a), folder: true, need: "", size: 0, mtime: 0, ctime: 0, crc: 0 });
    else if (kind === "F") items.push({ need: needs[Number(a)].id, size: Number(b), mtime: Number(c), ctime: Number(d), crc: parseInt(e, 16), path: plain(f) });
  }
  return { id: needs[0].id, needs: needs.slice(1), items };
}
