import { PAGE } from "./pages";
import type { ExploreDo, ExploreSort } from "./explore-types";
import { shared } from "./store";

// What the folders of a PC and those of a cloud have in common in the backup file explorer: why something cannot be done, and the order of the lines.
export type No = Partial<Record<ExploreDo, string>>;
export const OUTSIDE = "저장소 밖은 보기만 가능", NOT_OURS = "백업 파일이 아니라 보기만 가능", WITHIN = "백업 파일 안은 보기만 가능", LOOKS = "확인 중", RUNS = "백업 중. 끝난 뒤 가능", RENAME = "백업 기록의 이름과 달라져 이름 바꾸기 불가", OURS = "백업 대시보드가 쓰는 파일", TO_PERMANENT = "영구 저장소에만 놓을 수 있음";
export const ONLY_ZIP = "zip 안은 보기와 꺼내기만 가능";
export const ONLY_DROP = "빈 폴더는 삭제만 가능";
export const all = (why: string): No => ({ move: why, copy: why, rename: why, delete: why });
export const soon = <T>(work: Promise<T>, ms = 2000) => Promise.race([work.catch(() => null), new Promise<null>((done) => { setTimeout(() => done(null), ms).unref(); })]); // a share that is gone can take minutes to say so
export const running = (card: string) => shared.active.has(card);

// foreign: backup files of another store with the same folder. bytes: of all others in it, null when that is not known. only: why it can only be copied as a whole.
export type Inside = { backups: number; others: number; bytes: number | null; no?: string; foreign?: number };
export function insideNo(inside: Inside | undefined, busy: () => boolean, only: () => string): No {
  if (!inside) return all(LOOKS);
  if (inside.others) return all(`백업 파일이 아닌 것 ${inside.others}개 있음`);
  if (!inside.backups) return all("백업 파일이 없는 폴더는 보기만 가능");
  if (busy()) return all(RUNS);
  const no: No = inside.no ? all(inside.no) : {}, why = only();
  return why ? { move: why, rename: why, delete: why, ...(no.copy && { copy: no.copy }) } : no;
}
export const ONLY_COPY = { store: "저장소 폴더는 복사만 가능", home: "백업 카드가 저장하는 폴더는 복사만 가능", holds: "안에 저장소가 있어 복사만 가능", both: "다른 저장소의 백업 파일도 있어 복사만 가능" };

// ---- The order, and one page of it ----

export const plain = (s: string) => s.normalize("NFC").toLowerCase();
export const byName = new Intl.Collator("ko", { numeric: true });
const SORTS: ExploreSort[] = ["name", "at", "bytes", "card"];
export const sortOf = (raw: unknown) => SORTS.find((s) => s === raw) ?? "name";
export type Sorted = { path: string; name: string; at?: string; line: boolean; size: number; card: string }; // line: a folder, and no backup file
export function compare(sort: ExploreSort, down: boolean) {
  const turn = down ? -1 : 1, name = (a: Sorted, b: Sorted) => byName.compare(a.name, b.name) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const by = { name, at: (a: Sorted, b: Sorted) => (Date.parse(a.at ?? "") || 0) - (Date.parse(b.at ?? "") || 0), bytes: (a: Sorted, b: Sorted) => a.size - b.size, card: (a: Sorted, b: Sorted) => byName.compare(a.card, b.card) }[sort];
  return (a: Sorted, b: Sorted) => Number(b.line) - Number(a.line) || (sort === "card" ? Number(!a.card) - Number(!b.card) : 0) || turn * by(a, b) || name(a, b);
}
// As eggs: card by card, the newest first.
type Egg = { file: { card: { id: string; name: string }; name: string; at?: string } };
export const byEgg = ({ file: a }: Egg, { file: b }: Egg) => byName.compare(a.card.name, b.card.name) || (a.card.id < b.card.id ? -1 : a.card.id > b.card.id ? 1 : 0) || (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0) || byName.compare(a.name, b.name);
export function pageOf<T extends { path: string }>(lines: T[], after: unknown): { items: T[]; next?: string } {
  let from = 0;
  if (typeof after === "string" && after) {
    const [, nth, last] = /^(\d+) ([\s\S]+)$/.exec(after) ?? [];
    if (last === undefined) throw new Error("다음 목록의 위치가 올바르지 않음");
    from = lines.findIndex((one) => one.path === last) + 1 || Math.min(Number(nth), lines.length);
  }
  const items = lines.slice(from, from + PAGE), end = from + items.length;
  return { items, ...(end < lines.length && { next: `${end} ${items.at(-1)!.path}` }) };
}
