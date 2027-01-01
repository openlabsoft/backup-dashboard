import type { ExploreCarry, ExploreCheck, ExploreEntry, ExploreFolder, ExploreGoal, ExploreItem } from "@/lib/explore-types";
import type { TaskView } from "@/lib/disks";
import { TransferResult } from "@/lib/transfer-result";
import { tr } from "@/i18n";
import { ask } from "../ask";
import type { Way } from "../Carry";
import type { Egg } from "../files-of";
import { SAME } from "../lines-of";
import { type Goal, type Load, sendMany, ships } from "../send-many";
import { drawDeletion, drawMany } from "../transfers";
import { COPIED, DELETED, during, shut, trace } from "./steps";

// How files and folders of the explorer are sent and deleted. Every file goes the very way that it goes from a card, see send-many.ts. Only the folders around them are left to explore-moves.ts.
export type Party<One = ExploreEntry> = { pc: string; home: string; title: string; entries: One[] }; // what was taken together; home, title: the id and the name of the folder that it was taken from
export type Spot = { pc: string; path: string };
export type Ready = { items: ExploreItem[]; folders: ExploreFolder[]; goal: ExploreGoal };
const ONLY_CARD = "이 카드의 폴더에만 놓을 수 있음", NOT_OURS = "백업 파일이 아니라 보기만 가능";
export const ONE_PC = "같은 PC 안에서만 가능"; // into a folder outside of the stores
export const isOut = ({ file }: ExploreEntry) => !!file?.place.startsWith("out "); // a backup file that the dashboard put outside of the stores, see lib/outs.ts

const check = (pc: string, body: { paths?: string[]; to?: string }) => ask<ExploreCheck>("/api/explore/check", "POST", body, pc);
type Paths = Party<Pick<ExploreEntry, "path">>;
const pathsOf = (party: Paths) => party.entries.map((one) => one.path);
export const inspect = (party: Paths) => check(party.pc, { paths: pathsOf(party) });
export const goalAt = async ({ pc, path }: Spot) => (await check(pc, { to: path })).goal!;
// What there is to send, and where it goes: two PCs are asked when it goes from one to another.
export async function prepare(party: Paths, to: Spot): Promise<Ready> {
  if (to.pc === party.pc) { const its = await check(to.pc, { paths: pathsOf(party), to: to.path }); return { ...its, goal: its.goal! }; }
  const [its, goal] = await Promise.all([inspect(party), goalAt(to)]);
  return { ...its, goal };
}

// As the cards have it, with only what is needed to send it. bytes: null while it is not known.
export function eggOf(pc: string, { path, name, bytes, file }: ExploreEntry): Egg {
  const { card, place, guest, depot } = file!;
  return { id: path, job: { ...card, pc: pc || undefined, log: [] }, nth: 1, name, size: bytes, shapes: [file!.shape], sync: false, fresh: false, spots: [{ id: place, pc, name, dir: "", copy: file!.copy, file: { job: card.id, place, name: file!.name, bytes, depot, guest, at: file!.at } }] } as unknown as Egg;
}
const same = (a: string, b = "") => a.normalize("NFC").toUpperCase() === b.normalize("NFC").toUpperCase();
// One file on its way there, or why it cannot go at all.
export function loadOf(item: ExploreItem, { goal }: Ready, from: string, to: Spot): { load?: Load; why: string } {
  const { entry, rel } = item, { file } = entry;
  if (goal.out ?? goal.no) return { why: goal.out ?? goal.no };
  if (!file) return { why: entry.no?.copy ?? NOT_OURS };
  if (item.here) return { why: SAME };
  if (goal.out !== undefined) return from === to.pc ? { load: { egg: eggOf(from, entry), to: { pc: to.pc, depot: "", out: [to.path.replace(/[\\/]$/, ""), rel].filter(Boolean).join("/") + (/[\\/]$/.test(to.path) && !rel ? "/" : ""), cloud: false, title: goal.title } }, why: "" } : { why: ONE_PC };
  if (goal.job && (goal.job !== file.card.id || from !== to.pc || file.guest)) return { why: "다른 백업 카드의 저장소" };
  const sub = [goal.sub, rel].filter(Boolean).join("/"), own = !sub || same(sub, goal.homes[file.card.id]);
  const its: Goal = { pc: to.pc, depot: goal.depot ?? "", ...(!goal.depot && { store: goal.store }), cloud: !!goal.cloud, title: goal.title };
  const load: Load = { egg: eggOf(from, entry), to: its };
  // What comes from another PC, or goes into a cloud, always lies in the folder that its card has there.
  if (!own && (goal.store || ships(load) || file.card.id.startsWith("virtual-"))) return { why: ONLY_CARD };
  return { load: { ...load, to: { ...its, ...(sub && goal.depot && { sub }) } }, why: "" };
}

let turns = 0;
const now = () => new Date().toISOString();
function told(way: Way, title: string, of: number, wrong?: unknown) {
  const result = new TransferResult();
  if (wrong) result.fail(wrong); else result.done = of;
  drawMany(`folders ${++turns}`, { kind: way, to: title, nth: of, of, share: 1, waiting: false, ended: { good: !wrong, text: result.text(way === "move"), at: now() } }, async () => {});
}

const carry = (way: Way, its: ExploreFolder[], to: Spot) => ask("/api/explore/carry", "POST", { paths: its.map((one) => one.path), to: to.path, move: way === "move" } satisfies ExploreCarry, to.pc);
export const swiftly = (swift: ExploreFolder[], to: Spot, title: string) => carry("move", swift, to).then(() => told("move", title, swift.reduce((n, one) => n + one.files, 0)), (e) => told("move", title, swift.length, e));

// loads: the files that are sent one by one, each with the item that it was made of; swift: folders that only get another path; folders: those that are made there, and taken away here, once their files have gone. home: what the folder that they come from is called.
export const send = (way: Way, { loads, swift, folders, from, to, title, home }: { loads: (Load & { item: ExploreItem })[]; swift: ExploreFolder[]; folders: ExploreFolder[]; from: string; to: Spot; title: string; home: string }, changed: () => void) => during(async () => {
  const paths = (some: ExploreFolder[]) => some.map((one) => one.path);
  const keep = way === "move" ? await trace({ pc: from, title: home, files: loads.map(({ item, over }) => ({ ...item, over: !!over })), folders: paths(swift), tops: paths(folders), to: to.path, far: from !== to.pc || to.path.startsWith("cloud:") }) : undefined;
  if (swift.length) {
    await swiftly(swift, to, title);
    changed();
  }
  const went = !loads.length || await sendMany(loads, way, changed);
  if (went && folders.length && from === to.pc) await carry(way, folders, to).catch((e) => told(way, title, folders.length, e));
  if (keep) await keep(); else shut(COPIED);
  changed();
});

const POLL = 400; // ms
// Deletes each of them only where it lies, in the way the view of the disks does, and then the folders that are empty.
export const remove = ({ pc, pcName, title, files, folders: all }: { pc: string; pcName: string; title: string; files: ExploreEntry[]; folders: ExploreFolder[] }, changed: () => void) => during(async () => {
  const id = `explorer ${++turns}`, why = new Set<string>();
  const empties = all.filter((one) => !one.files), folders = all.filter((one) => one.files), of = files.length + empties.length; // empties: with nothing in them, each counts by itself
  const drop = (paths: string[]) => ask("/api/explore/carry", "POST", { paths, move: true } satisfies ExploreCarry, pc);
  let gone = 0, failed = 0, stopped = false;
  const show = (text?: string) => drawDeletion(id, { pc, pcName, title, stop: async () => { stopped = true; } }, { nth: Math.min(of, gone + failed + 1), of, share: of ? (gone + failed) / of : 1, ...(text !== undefined && { ended: { good: !failed && !stopped, text, at: now() } }) }, failed > 0);
  show();
  for (const { file } of files) {
    if (stopped) break;
    try {
      let task = await ask<TaskView>("/api/disks/drop", "POST", { id: file!.card.id, place: file!.place, name: file!.name, every: false, single: true }, pc);
      for (let wait = 60; !task.over; wait = Math.min(POLL, wait * 2)) {
        await new Promise((done) => setTimeout(done, wait));
        task = await ask<TaskView>(`/api/disks/task/${task.id}`, "GET", undefined, pc);
      }
      const [row] = task.rows;
      if (row.state !== "gone") throw new Error(row.why ?? "처리 실패");
      gone++;
    } catch (e) { failed++; why.add((e as Error).message); }
    show();
    changed();
  }
  for (const { path } of empties) {
    if (stopped) break;
    await drop([path]).then(() => { gone++; }, (e: Error) => { failed++; why.add(e.message); });
    show();
  }
  if (folders.length && !stopped) await drop(folders.map((one) => one.path)).catch((e: Error) => { failed++; why.add(e.message); });
  show([stopped ? tr("취소됨") : "", tr(stopped ? `${gone}개 삭제됨` : `${gone}개 삭제 완료`), failed ? tr(`${failed}개 실패`) : ""].filter(Boolean).join(", ") + (why.size ? ` (${[...why].map(tr).join(", ")})` : ""));
  if (gone || folders.length) shut(DELETED);
  changed();
});
