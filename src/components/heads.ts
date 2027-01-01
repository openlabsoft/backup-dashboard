import { useEffect } from "react";
import { tr } from "@/i18n";
import type { DepotView, JobView, PcView } from "@/lib/types";
import { type Aim, type Shelf, together } from "./CarryMany";
import { holds, reaches } from "./Carry";
import type { Egg } from "./files-of";
import { HAS, liesIn, type Line, linesOf, lying, NO_STORES, refusedBy } from "./lines-of";

// The head of every card takes eggs, folded or open: what is put there is asked for which store of that card it is, see Dragged.tsx.
const CARD = "card ";
const cards = new Map<string, JobView>(); // as they are on the page now
export const headOf = (id: string) => CARD + id;
export const cardIn = (store: string) => (store.startsWith(CARD) ? store.slice(CARD.length) : undefined);
export const cardAt = (store: string) => cards.get(cardIn(store) ?? "");
export const someCard = (takes: (card: JobView) => boolean) => [...cards.values()].some(takes);
export function useHead(job: JobView) {
  useEffect(() => { cards.set(job.id, job); return () => { cards.delete(job.id); }; }, [job]);
}
export const PUT = "놓으면 저장소 선택";

// The stores of the card on whose head eggs are put, and why some of them take none. aim: where one egg goes that is put there.
type AimAt = (card: JobView, egg: Egg, line: string) => Aim;
const storesAt = (card: JobView) => linesOf(card).filter((one) => one.to);
export const lineAt = (card: JobView, id: string): Line => storesAt(card).find((one) => one.id === id)!;
export const shelvesAt = (card: JobView, party: Egg[], pcs: PcView[], depots: Record<string, DepotView[] | undefined>, aim: AimAt): Shelf[] => storesAt(card).map(({ id, title, drive, to }) => ({ id, title, drive, pc: [pcs.length > 1 && pcs.find((one) => one.id === (card.pc ?? ""))?.name, depots[card.pc ?? ""]?.find((one) => one.id === to && one.title !== title)?.title].filter(Boolean).join("\u2002"), free: card.rooms?.[id]?.free, no: together(party.map((egg) => aim(card, egg, id).why)) }));
export const refusedAt = (card: JobView, party: Egg[], aim: AimAt) => { const all = storesAt(card); return !party.length ? "조회 불가" : !all.length ? NO_STORES : together(all.map(({ id }) => together(party.map((egg) => aim(card, egg, id).why)))); };
// Another card takes an egg only in a store for all, its own one in every permanent store.
export function aimAtHead(card: JobView, egg: Egg, line: string, pcs: PcView[]): Aim {
  const to = lineAt(card, line), pc = card.pc ?? "", goal = { pc, depot: to.to!, cloud: !!to.drive, title: to.title };
  if (card.id !== egg.job.id) return { why: refusedBy(card, to, egg, pcs, true), to: goal };
  const own = card.stores?.find((s) => !s.depot && s.id === to.to), at = pcs.find((one) => one.id === pc), lies = lying(egg, (s) => s.pc === pc && liesIn(s, to), true);
  const why = (lies !== HAS && lies) || to.no || (at ? egg.spots.map((s) => reaches(pcs, egg.job, at, s.pc, !!to.drive || !!s.file.guest)).sort((a, b) => a.length - b.length)[0] : "연결 끊김") || holds(egg, card);
  return { why, to: own ? { ...goal, depot: "", store: own.id } : goal };
}

// Only colours change, and a few words stand on the one it is held over, so nothing moves. why: nothing can be put there.
export function markHeads(over: string, words: boolean, whyOf: (card: JobView) => string) {
  const marked: HTMLElement[] = [];
  for (const [id, card] of cards) {
    const head = document.getElementById(id)?.querySelector<HTMLElement>(`[data-store="${CSS.escape(headOf(id))}"]`), its = over === headOf(id), why = head ? whyOf(card) : "";
    if (!head || (why && !its)) continue;
    head.dataset.drop = why ? "no" : its ? "over" : "yes";
    if (its && words) head.dataset.tag = tr(why || PUT);
    marked.push(head);
  }
  return () => { for (const head of marked) { delete head.dataset.drop; delete head.dataset.tag; } };
}
