import { createElement, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { ExploreDo, ExploreEntry, ExploreGoal } from "@/lib/explore-types";
import type { Way } from "../Carry";
import { explain } from "../explain";
import { ONLY_KEPT, SAME } from "../lines-of";
import { Browse } from "../Finder";
import { may, ONLY_LOOK, OWN, visit } from "../me";
import { Remove, Rename } from "./Asks";
import { FreeOr, FreeRemove } from "./FreeAsks";
import Ghost from "./Ghost";
import { goalAt, ONE_PC, type Party, type Spot } from "./moves";
import { idOf, type Pane } from "./pane";
import Put, { type Wish } from "./Put";
import type { Explorer } from "./state";
import { useTake } from "./take";
import { OFF, undo, useUndo } from "./undo";
import { Outside } from "./Windows";

// What is done with the chosen files and folders: cutting, copying, pasting, dragging, renaming and deleting, with the keys for it, the windows that ask first and the progress.
export type Acts = {
  why: (what: ExploreDo | "paste", into?: string) => string; // why it cannot be done with what is chosen now; empty when it can. into: of pasting, the folder; else the one that is open
  cut: () => void; copy: () => void; paste: (into?: unknown) => void; rename: () => void; remove: () => void; // into: the path of a folder on the PC that is open; anything else, as what a button hands over, is the folder that is open
  takeOut: () => void; whyOut: () => string; // what is chosen in a zip goes into a folder that is asked for
  undo: { text: string; why: string; go: () => void }; // text: what would go back now; why: why nothing can
  over: (move: boolean) => void; // in the view with two halves: what is chosen goes into the folder of the other half (the one of x.panes that is not x.pane)
  whyOver: (move: boolean) => string; // why it cannot
  // Spread on everything that stands for a place or a file: a line, an egg, a line of the tree, a favourite, a step of the address. folder: something can be put into it.
  mark: (pc: string, path: string, folder?: boolean) => Record<`data-${string}`, string | undefined>;
  shown: React.ReactNode; // the windows, what follows the pointer, the progress
};

// What a folder said about being a goal, until something changes.
const learned = new Map<string, ExploreGoal | string>();
const learn = (spot: Spot) => goalAt(spot).catch((e: Error) => e.message).then((its) => { learned.set(idOf(spot.pc, spot.path), its); });
const partyOf = (pane: Pane): Party => ({ pc: pane.pc, home: pane.spot.kind === "folder" ? idOf(pane.pc, pane.spot.path) : "", title: pane.page?.name ?? "", entries: pane.chosen });
const spotOf = (pane?: Pane): Spot | undefined => (pane?.spot.kind === "folder" ? { pc: pane.pc, path: pane.spot.path } : undefined);
const isFree = (edit: boolean, entries: ExploreEntry[]) => edit && entries.some((one) => one.free); // some of them lie outside of the stores, and that can be changed now
// Why it can be done with none of them. What can be done with some is done with those, and the window says what stays.
function none(entries: ExploreEntry[], what: ExploreDo, edit = false) {
  const why = ({ no, free }: ExploreEntry) => (edit && free ? free[what] ?? "" : no?.[what] && free && !free[what] && !edit && may("admin") ? OFF : no?.[what] ?? "");
  return entries.length && entries.every(why) ? why(entries[0]) : "";
}
const mayNot = (what: ExploreDo) => (may(what === "copy" ? "edit" : "delete") ? "" : what === "copy" ? "권한 없음" : "삭제 권한 없음");
// The button of the same deed, above the lines: there a key says why it cannot.
const say = (key: string, why: string) => explain(document.querySelector<HTMLElement>(`button[title$="(${key})"]`) ?? document.body, why);

type Clip = { party: Party; way: Way };
type Asking = { kind: "put"; wish: Wish; clip?: true } | { kind: "rename" | "remove" | "out"; party: Party };

export function useActs(x: Explorer): Acts {
  const { pane, panes } = x, ghost = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState<Clip>(), [asking, setAsking] = useState<Asking>();
  const close = () => setAsking(undefined), undoes = { ...useUndo(x.edit), go: () => void undo(x) };
  useEffect(() => { const clear = () => learned.clear(); addEventListener("explorer-refresh", clear); return () => removeEventListener("explorer-refresh", clear); }, []);

  // Why nothing of these can be put there, as far as it is known.
  function whyInto({ pc, path }: Spot, party: Party, way?: Way): string | undefined {
    if (pc === OWN) return ONLY_LOOK;
    const { entries } = party, id = idOf(pc, path), ways: Way[] = way ? [way] : ["move", "copy"], free = isFree(x.edit, entries), said = learned.get(id);
    const shown = panes.find((one) => one.pc === pc && one.page?.path === path)?.page ?? panes.flatMap((one) => (one.pc === pc ? one.page?.entries ?? [] : [])).find((one) => one.path === path);
    const take = typeof said === "object" ? said.out : shown?.take, outer = take !== undefined; // into a folder outside of the stores
    const not = ways.map((one) => mayNot(one) || none(entries, one, outer && x.edit));
    if (not.every(Boolean)) {
      if (!free || outer) return not.at(-1);
      return typeof said === "string" ? said : said || shown ? shown?.drop || "저장소에는 백업 파일만 넣을 수 있음" : undefined;
    }
    if (id === party.home && !(way === "copy" && free && outer)) return SAME;
    if (typeof said === "string") return said;
    if (outer) return pc !== party.pc ? ONE_PC : take;
    if (said) return said.no || (said.job && entries.every((one) => one.file && one.file.card.id !== said.job) ? "다른 백업 카드의 저장소" : "");
    if (x.rootsOf(pc)?.roots?.stores.some((one) => one.path === path && one.role === "backup")) return ONLY_KEPT;
    return shown?.drop;
  }
  const why: Acts["why"] = (what, into) => {
    if (what === "paste") {
      const to = into === undefined ? spotOf(pane) : { pc: pane.pc, path: into };
      return !clip ? "잘라내거나 복사한 것 없음" : !to ? "폴더 안에서만 가능" : whyInto(to, clip.party, clip.way) ?? "";
    }
    const { chosen } = pane;
    return !chosen.length ? "선택한 것 없음" : what === "rename" && chosen.length > 1 ? "하나만 선택해야 가능" : mayNot(what) || none(chosen, what, x.edit);
  };
  const facing = panes.find((one) => one !== pane);
  const whyOver = (move: boolean) => { const to = spotOf(facing), way = move ? "move" : "copy"; return why(way) || (to ? whyInto(to, partyOf(pane), way) ?? "" : "폴더 안에서만 가능"); };

  const take = (way: Way) => { if (!why(way)) setClip({ party: partyOf(pane), way }); };
  const paste = (into?: unknown) => {
    const path = typeof into === "string" ? into : undefined, to = path === undefined ? spotOf(pane) : { pc: pane.pc, path };
    if (clip && to && !why("paste", path)) setAsking({ kind: "put", clip: true, wish: { ...clip, to } });
  };
  const over = (move: boolean) => { const to = spotOf(facing); if (to && !whyOver(move)) setAsking({ kind: "put", wish: { party: partyOf(pane), to, way: move ? "move" : "copy" } }); };
  const whyOut = () => (may("admin") ? why("copy") : "권한 없음"), takeOut = () => { if (whyOut()) return; visit(pane.pc); setAsking({ kind: "out", party: partyOf(pane) }); };
  const askFor = (kind: "rename" | "remove") => { if (!why(kind === "remove" ? "delete" : kind)) setAsking({ kind, party: partyOf(pane) }); };

  useTake(x, {
    why: whyInto, learn,
    onDrop: ({ party, to, at, why: no }) => {
      if (no) return explain(at, no);
      setAsking({ kind: "put", wish: { party, to, ...(!at.hasAttribute("data-ground") && { at }) } });
    },
    onPin: ({ pc, entries }, at) => {
      if (pc === OWN) return explain(at, ONLY_LOOK);
      const folders = entries.filter((one) => one.folder);
      if (!folders.length) return explain(at, "폴더만 고정 가능");
      for (const { path, name } of folders) dispatchEvent(new CustomEvent("explorer-pin", { detail: { pc, path, name } }));
    },
  }, ghost);

  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || (e.target as Element).closest?.("input:not([type=checkbox]), textarea, select, [contenteditable]") || document.querySelector("dialog[open], [role=menu]")) return;
    const ctrl = e.ctrlKey || e.metaKey, does = (key: string, what: ExploreDo | "paste", run: () => void) => { e.preventDefault(); const no = why(what); if (no) say(key, no); else run(); };
    // By the place of the key: with Korean letters it has another name.
    if (ctrl && !e.shiftKey) {
      if (e.code === "KeyA" && pane.page) { e.preventDefault(); pane.choose(pane.page.entries.map((one) => one.path)); }
      else if (e.code === "KeyX") does("Ctrl+X", "move", () => take("move"));
      else if (e.code === "KeyC" && !getSelection()?.toString()) does("Ctrl+C", "copy", () => take("copy"));
      else if (e.code === "KeyV") does("Ctrl+V", "paste", paste);
      else if (e.code === "KeyZ") { e.preventDefault(); if (e.repeat) return; if (undoes.why) explain(document.body, undoes.why); else undoes.go(); }
    } else if (ctrl || e.shiftKey) return;
    else if (e.key === "F2") does("F2", "rename", () => askFor("rename"));
    else if (e.key === "Delete") does("Delete", "delete", () => askFor("remove"));
    else if (e.key === "F5") { e.preventDefault(); x.refresh(); }
    else if (e.key === "Escape" && clip) setClip(undefined);
  });
  useEffect(() => { const on = (e: KeyboardEvent) => key(e); addEventListener("keydown", on); return () => removeEventListener("keydown", on); }, []);

  const putting = ({ wish, clip }: Asking & { kind: "put" }) => {
    const its = { wish, onBegin: (way: Way) => { if (clip && way === "move") setClip(undefined); }, onDone: x.refresh, onClose: close }, key = `${wish.to.path} ${wish.way}`, put = <Put key={key} {...its} />;
    return isFree(x.edit, wish.party.entries) ? <FreeOr key={key} {...its} pcName={x.pcName(wish.party.pc)} store={put} /> : put;
  };
  const gone = useMemo(() => new Set(clip?.way === "move" ? clip.party.entries.map((one) => idOf(clip.party.pc, one.path)) : []), [clip]);
  return {
    why, whyOver, over, whyOut, takeOut, undo: undoes, paste, cut: () => take("move"), copy: () => take("copy"), rename: () => askFor("rename"), remove: () => askFor("remove"),
    mark: (pc, path, folder) => { const id = idOf(pc, path); return { "data-path": id, "data-into": folder ? "" : undefined, "data-cut": gone.has(id) ? "" : undefined }; },
    shown: <>
      <Ghost at={ghost} />
      {asking?.kind === "put" && putting(asking)}
      {asking?.kind === "out" && <Outside><Browse title="꺼낼 폴더 선택" start="" files={false} make onPick={(path) => setAsking({ kind: "put", wish: { party: asking.party, to: { pc: asking.party.pc, path }, way: "copy" } })} onClose={close} /></Outside>}
      {asking?.kind === "rename" && <Rename party={asking.party} free={isFree(x.edit, asking.party.entries)} onDone={x.refresh} onClose={close} />}
      {asking?.kind === "remove" && createElement(isFree(x.edit, asking.party.entries) ? FreeRemove : Remove, { party: asking.party, pcName: x.pcName(asking.party.pc), onDone: x.refresh, onClose: close })}
    </>,
  };
}
