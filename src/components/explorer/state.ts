import { createContext, useContext } from "react";
import { tr } from "@/i18n";
import { inZip, packNo, zipOf } from "@/lib/explore-path";
import type { ExploreEntry, ExploreRoots, ExploreSort } from "@/lib/explore-types";
import type { DepotView, JobView, PcView } from "@/lib/types";
import { explain } from "../explain";
import { OWN } from "../me";
import type { Acts } from "./acts";
import type { Account } from "./clouds";
import type { Cols } from "./Columns";
import type { Wide } from "./Edge";
import type { Spot } from "./link";
import type { Menus } from "./menus";
import { idOf, type Order, type Pane } from "./pane";
import type { Mine } from "./signs";

// What all parts of the explorer share.
export type View = "huge" | "big" | "mid" | "small" | "brief" | "list" | "tiles" | "content" | "eggs" | "two"; // list: with the details
export type Group = "none" | "card" | "day";
export type Roots = { roots?: ExploreRoots; problem?: string; busy: boolean };
export type Explorer = {
  pcs: PcView[]; jobs: JobView[]; depots: Record<string, DepotView[]>; // the virtual ones too
  pcName: (pc: string) => string;
  rootsOf: (pc: string) => Roots | undefined; // of a PC that was opened once
  wantRoots: (pc: string, again?: boolean) => void;
  accounts: Account[]; // the clouds of all PCs
  pane: Pane; // the one that is worked in
  panes: Pane[]; // all that are open: two in the view with two halves
  work: (nth: number) => void; // from now on in this one of them
  go: (spot: Spot, chosen?: string) => void; // in the pane that is worked in. chosen: the path of what is chosen there
  beside: (spot: Spot) => void; // in the other half
  back: () => void; forward: () => void; canBack: boolean; canForward: boolean;
  up: () => void;
  refresh: () => void; // everything that is shown is read anew: after each change
  view: View; setView: (view: View) => void;
  order: Order; setOrder: (order: Order) => void;
  group: Group; setGroup: (group: Group) => void;
  details: boolean; setDetails: (on: boolean) => void;
  trees: boolean; setTrees: (on: boolean) => void; // the folders in both halves
  wide: Wide; setWide: (wide: Wide) => void;
  cols: Cols; setCols: (cols: Cols) => void;
  edit: boolean; setEdit: (on: boolean) => void; // what lies outside of the stores can be changed too. Off again with each new page
};
export type Whole = Explorer & { acts: Acts; menus: Menus };
export const Shared = createContext<Whole | null>(null);
export const useExplorer = () => useContext(Shared)!;

export const SORTS: [ExploreSort, string][] = [["name", "이름"], ["at", "날짜"], ["bytes", "용량"], ["card", "백업 카드"]];
// As in the explorer of Windows, each with the letter that chooses it in the menu; then those that only this page has.
export const VIEWS: [View, string, Mine | "egg", string?][] = [
  ["huge", "아주 큰 아이콘(X)", "huge", "X"], ["big", "큰 아이콘(R)", "big", "R"], ["mid", "보통 아이콘(M)", "mid", "M"], ["small", "작은 아이콘(N)", "small", "N"],
  ["brief", "간단히(L)", "brief", "L"], ["list", "자세히(D)", "list", "D"], ["tiles", "타일(S)", "tiles", "S"], ["content", "내용(T)", "content", "T"],
  ["eggs", "알", "egg"], ["two", "두 칸", "two"],
];
// Without the letter, on the button. In its language already.
export const viewWord = (view: View) => tr(VIEWS.find(([id]) => id === view)?.[1] ?? "").replace(/\s*\([A-Z]\)$/, "");
export const GROUPS: [Group, string][] = [["none", "없음"], ["card", "백업 카드"], ["day", "날짜"]];
// Nothing can be done with it, only looked at.
export const onlyLooks = ({ path, folder, file, free }: ExploreEntry, edit: boolean) => !folder && !zipOf(path) && !file && !(edit && free && !free.move);
// Why a file that holds others cannot be opened like a folder; empty when it can, and undefined when it is none.
export const packWhy = ({ name, folder, file, path }: ExploreEntry) => { const no = folder || file?.shape === "folder" ? undefined : packNo(name); return no === "" && zipOf(path) ? "zip 안의 zip은 꺼낸 뒤 열기 가능" : no; };
// Opens what was pressed twice: a folder, or a zip as if it was one. Another file shows its details.
export const openEntry = (x: Explorer, pc: string, one: ExploreEntry) => {
  const no = pc === OWN ? undefined : packWhy(one);
  if (one.folder) x.go({ kind: "folder", pc, path: one.path });
  else if (no === "") x.go({ kind: "folder", pc, path: inZip(one.path) });
  else if (no) explain(document.querySelector<HTMLElement>(`[data-ground] [data-path="${CSS.escape(idOf(pc, one.path))}"]:not([data-tree] *)`) ?? document.body, no);
  else if (!x.details) x.setDetails(true);
};
