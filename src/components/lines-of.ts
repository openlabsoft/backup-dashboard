import { tr } from "@/i18n";
import { storeAt } from "@/lib/lying";
import { placesOf, titleOf } from "@/lib/places";
import type { Drive, JobView, PcView } from "@/lib/types";
import { permanentName } from "@/lib/words";
import { holds, reaches } from "./Carry";
import { may } from "./me";
import type { Egg, Spot } from "./files-of";

// The lines of an open card that eggs lie in and are dragged to.
export type Line = { id: string; title: string; drive?: Pick<Drive, "s3" | "folder">; to?: string; same?: string[]; no: string }; // to: the store that takes it; same: others that are the same folder; no: why nothing can be put there

export const ONLY_KEPT = "영구 저장소에만 놓을 수 있음"; // said for every backup store, whatever lies there, but the one the egg was taken from
export const linesOf = (job: JobView): Line[] => [
  ...placesOf(job).flatMap(({ id, dest, drive }) => ((drive ? drive.folder : dest) ? [{ id, title: titleOf(job, id), no: ONLY_KEPT }] : [])),
  ...(job.method === "sync" ? [] : [
    ...(job.stores ?? []).map((s, i) => ({ id: storeAt(s.id), title: permanentName(s.name) || `영구 저장소 ${i + 1}`, to: s.depot?.id ?? s.id, same: s.depot?.same, no: s.dest ? "" : "설정 필요" })),
    ...(job.cloudStores ?? []).map((s) => ({ id: storeAt(s.id), title: s.title, drive: s.drive, to: s.id, same: s.same, no: s.lacks ?? "" })),
  ]),
];
// What lies in another store that is the same folder lies here too.
const inStore = (s: Spot, { to, same }: Pick<Line, "to" | "same">) => s.file.depot === to || !!same?.includes(s.file.depot ?? "");
const isHere = (s: Spot, { id, to }: Line) => (to ? s.file.depot === to || s.id.startsWith(`${id} `) : !s.copy && s.id === id);
export const liesIn = (s: Spot, line: Line) => isHere(s, line) || (!!line.to && inStore(s, line));

// An egg was dropped where that backup lies already: nothing is done then. SAME: that is where it was taken from. One that stands for files in several stores was taken from none of them.
export const SAME = "같은 저장소입니다", HAS = "이미 있는 파일입니다";
export const lying = ({ spots, also }: Pick<Egg, "spots" | "also">, there: (s: Spot) => boolean, kept: boolean) => (spots.length === 1 && there(spots[0]) ? SAME : !kept ? ONLY_KEPT : [...spots, ...also ?? []].some(there) ? HAS : "");
// How such a store looks while the egg is dragged, and what stands on it then.
const TAGS: Record<string, string> = { here: "지금 위치", has: "이미 있음" };
export const lyingDrop = (reason: string) => (reason === SAME ? "here" : reason === HAS ? "has" : undefined);
export const tagOf = (drop = "") => (TAGS[drop] ? tr(TAGS[drop]) : undefined);
const OVERWRITES = "이미 있음, 놓으면 덮어쓰기";
// The same for whatever is held: why a store does not take it, what it looks like then, and what stands on it. Where it lies already it can be put too, and then it is asked whether that one is overwritten.
// refuses: with true it does not count that one with its name lies there.
export function landing(refuses: (over: boolean) => string) {
  const first = refuses(false), why = first === HAS && may("delete") ? refuses(true) : first, drop = lyingDrop(why) ?? (why ? "no" : undefined);
  return { why, drop, tag: !why && first === HAS ? tr(OVERWRITES) : tagOf(drop) };
}

// Another card takes it only in a store that all cards can use: there it goes into the folder of its own card, and is never counted as a backup of that other one.
export const NO_STORES = "이 카드에 영구 저장소 없음", FOR_ONE = "다른 카드의 개별 저장소";
export function refusedBy(card: JobView, to: Line, egg: Pick<Egg, "job" | "sync" | "spots" | "also">, list: PcView[], over: boolean) {
  const pc = card.pc ?? "", at = list.find((one) => one.id === pc);
  if (card.stores?.some((s) => !s.depot && s.id === to.to) || card.cloudStores?.some((s) => !s.link && s.id === to.to)) return FOR_ONE;
  const lies = lying(egg, (s) => s.pc === pc && inStore(s, to), true);
  if (lies && !(over && lies === HAS)) return lies;
  return to.no || (at ? egg.spots.map((s) => reaches(list, egg.job, at, s.pc, !!to.drive || !!s.file.guest)).sort((a, b) => a.length - b.length)[0] : "연결 끊김") || holds(egg, egg.job);
}

// Why an egg on a card is locked: it can be neither moved nor copied, or no store of the card is left to take it. Without its spots only a card without any store is known to be so.
export const lockOf = (egg: Pick<Egg, "sync" | "spots">, job: JobView) => holds(egg, job)
  || (linesOf(job).every((to) => !to.to || to.no || (egg.spots.length > 0 && egg.spots.every((s) => liesIn(s, to)))) ? "보낼 다른 영구 저장소 없음" : "");
