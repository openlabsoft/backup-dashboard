import { lazy, Suspense, useEffect, useEffectEvent, useState } from "react";
import { createPortal } from "react-dom";
import { hasLink } from "@/lib/cloud-link";
import { cloudOf } from "./clouds";
import type { ExploreCloud, ExploreDo, ExploreEntry, ExploreLinks, ExploreStep } from "@/lib/explore-types";
import type { FileSource } from "@/lib/types";
import { ask } from "../ask";
import type { Way } from "../Carry";
import { Depots, StorePcs } from "../depots";
import { noDrill } from "../Eggs";
import type { Egg } from "../files-of";
import { copy as toClipboard } from "../copy";
import { explain } from "../explain";
import { Sign } from "../Icon";
import { may, OWN } from "../me";
import type { Acts } from "./acts";
import { fetchMany, fetchOne, whyFetch } from "./fetches";
import Menu, { type Item } from "./Menu";
import { eggOf, isOut } from "./moves";
import { forget, ownRoot } from "./own";
import { isPinned, unpin } from "./kept";
import { openExplorer, type Spot, spotLink } from "./link";
import { whyCompare } from "./mates";
import { idOf } from "./pane";
import { pinAt } from "./Pins";
import { Dot, Glyph } from "./signs";
import { COPIED, LOST, shut, trace } from "./steps";
import { type Explorer, GROUPS, openEntry, packWhy, SORTS, VIEWS } from "./state";
import { About, NewFolder, Outside, SetStore } from "./Windows";

const Compare = lazy(() => import("./Compare")), Restore = lazy(() => import("../Restore")), DrillWindow = lazy(() => import("../DrillWindow")), Carry = lazy(() => import("../Carry"));

// The menus of the right button and the windows that open from them: a new folder, the properties, a folder as a store.
// name: what it is called when it is pinned; no: why it cannot be opened; go: how it is opened, when that is more than to go there; rest: what only this line can do.
type PlaceOf = { name: string; cloud?: ExploreCloud; no?: string; go?: () => void; rest?: Items };
type Items = (Item | "line")[];
export type Menus = {
  open: (e: React.MouseEvent, entry?: ExploreEntry) => void; // without one: for the empty room of the folder that is open. What is chosen is set before
  place: (e: React.MouseEvent<HTMLElement>, spot: Spot, its: PlaceOf) => void; // for a place that need not be open: in the tree, on the start page, among the disks, in the address
  show: (e: React.MouseEvent, items: Items, line?: boolean) => void; // these, and below them what can be done anywhere; for a line only to read it anew
  address: (on: HTMLElement, pc: string, path: string, cloud?: ExploreCloud) => Item[];
  newFolder: () => void; // in the folder that is open
  about: () => void; // of what is chosen, or of the folder that is open
  setStore: () => void; // the chosen folder, or the one that is open
  compare: () => void; whyCompare: () => string; // of what is chosen: two backups, or one with the one before it
  shown: React.ReactNode;
};

type Window = { pc: string } & ({ kind: "compare"; path: string; its: ExploreEntry[] } | { kind: "folder"; into: ExploreStep } | { kind: "about"; path: string; its: ExploreEntry[]; way: string } | { kind: "store"; folder: ExploreStep } | { kind: "restore"; job: string } | { kind: "test"; job: string; at: string; source: FileSource } | { kind: "carry"; way: Way; egg: Egg; keep?: () => Promise<void> }); // keep: tells once it has gone, so that it can be undone, see steps.ts
// Where something is typed the browser keeps its own menu: over http only that one can paste.
const TYPED = "input:not([type=checkbox], [type=radio], [type=button]), textarea, [contenteditable]";
type At = { left: number; right: number; top: number; bottom: number };

// Copies where they are: the path on the disk, or in a cloud the address that opens it in a browser.
async function copyAddress(on: HTMLElement, pc: string, paths: string[], cloud?: ExploreCloud) {
  try {
    const { texts } = await ask<ExploreLinks>("/api/explore/link", "POST", { paths }, pc);
    if (await toClipboard(texts.join("\n"))) explain(on, cloud ? "URL 경로 복사됨" : "경로 복사됨"); else explain(on, "복사 실패", 1500, undefined, true);
  } catch (e) { explain(on, (e as Error).message, 2500, 420, true); }
}
// Left out where the address cannot be told.
const address = (act: () => void, cloud?: ExploreCloud, keys?: string): Item[] => (cloud && !hasLink(cloud) ? [] : [{ id: "address", text: cloud ? "URL 복사" : "경로 복사", sign: <Sign of="link" />, keys, act }]);

// into: the folder that it is put into, instead of the one that is open.
type Into = { paste: (into?: string) => void; why: (what: ExploreDo | "paste", into?: string) => string };

export function useMenus(x: Explorer, its: Acts): Menus {
  const acts: Acts & Into = its;
  const { pane } = x, { page, chosen, pc, spot } = pane, here = spot.kind === "folder" ? idOf(pc, spot.path) : "";
  const [menu, setMenu] = useState<{ at: At; entry?: ExploreEntry; here: string }>(), [side, setSide] = useState<{ at: At; items: Items; label: string; inside?: Element }>(), [shown, setShown] = useState<Window>();

  const wayOf = (own: boolean) => page?.way.slice(0, own ? undefined : -1).map((step) => step.name).join(" › ") ?? "";
  const about = () => {
    if (!page) return;
    const [one] = chosen;
    setShown({ kind: "about", pc, path: one ? one.path : page.path, its: chosen, way: wayOf(!!one) });
  };
  const folderIn = (into: ExploreStep) => setShown({ kind: "folder", pc, into });
  const storeOf = (folder: ExploreStep) => setShown({ kind: "store", pc, folder });
  const newFolder = () => { if (page) folderIn(page); };
  const setStore = () => { const one = chosen.length === 1 && chosen[0].folder ? chosen[0] : page; if (one) storeOf({ path: one.path, name: one.name }); };

  // Two that are chosen with each other; one with the backup before it.
  const whyNotTwo = () => (!page || pc === OWN || page.zip || !chosen.length ? "백업 파일 선택 필요" : chosen.length > 2 ? "두 개까지 비교 가능" : chosen.map(whyCompare).find(Boolean) || (chosen.length === 1 && !chosen[0].file ? "두 개 선택 필요" : ""));
  const compare = () => { if (page && !whyNotTwo()) setShown({ kind: "compare", pc, path: page.path, its: chosen }); };
  const comparing = (): Item => ({ id: "compare", text: chosen.length > 1 ? "두 백업 비교" : "이전 백업과 비교", sign: <Sign of="swap" />, no: whyNotTwo(), act: compare });

  const cloud = cloudOf(page) ?? (chosen[0] && x.rootsOf(pc)?.roots?.stores.find((one) => one.path === chosen[0].path)?.cloud);
  const lineOf = ({ path }: ExploreEntry) => document.querySelector<HTMLElement>(`[data-ground] [data-path="${CSS.escape(idOf(pc, path))}"]:not([data-tree] *)`) ?? document.body;
  const copyChosen = () => void copyAddress(lineOf(chosen[0]), pc, chosen.map((one) => one.path), cloud);
  // Of several those that can be downloaded; why not when there are none. Left out for folders.
  const fetching = (): Item[] => {
    const files = chosen.filter((one) => !one.folder), some = files.filter((one) => !whyFetch(one)), n = some.length || files.length;
    return files.length ? [{ id: "fetch", text: chosen.length > 1 ? `${n}개 내려받기` : "내려받기", sign: <Glyph of="fetch" />, no: some.length ? "" : whyFetch(files[0]), act: () => void (some.length > 1 ? fetchMany(pc, some) : fetchOne(pc, some[0], () => lineOf(some[0]))) }] : [];
  };
  const keys = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || document.querySelector("dialog[open]") || (e.target instanceof Element && e.target.closest("input:not([type=checkbox]), textarea, select"))) return;
    if (e.code === "KeyC" && e.shiftKey && (e.ctrlKey || e.metaKey) && !e.altKey && chosen.length && !document.querySelector("[role=menu]")) {
      e.preventDefault();
      if (!e.repeat) { if (pc === OWN) explain(document.body, "경로를 알 수 없음"); else if (cloud && !hasLink(cloud)) explain(document.body, "URL을 알 수 없음"); else copyChosen(); }
      return;
    }
    if (e.key !== "Enter" || !e.altKey || e.ctrlKey) return;
    if (!page || spot.kind !== "folder") return;
    e.preventDefault();
    about();
  });
  useEffect(() => {
    const press = (e: KeyboardEvent) => keys(e);
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);

  // The key for the menu tells no place: then it stands below the line.
  function atOf(e: Pick<MouseEvent, "target" | "clientX" | "clientY">): At {
    const line = (e.target as Element).getBoundingClientRect(), none = !e.clientX && !e.clientY, point = { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY };
    return none ? { left: line.left + 40, right: line.left + 40, top: line.bottom, bottom: line.bottom } : point;
  }
  function open(e: React.MouseEvent, entry?: ExploreEntry) {
    e.preventDefault();
    if (!page) return show(e, []);
    setSide(undefined);
    setMenu({ at: atOf(e), entry, here });
  }
  const show = (e: Pick<MouseEvent, "target" | "clientX" | "clientY" | "preventDefault">, items: Items, line = false) => {
    e.preventDefault();
    setMenu(undefined);
    setSide({ at: atOf(e), items: items.length ? [...items, "line", ...(line ? [again] : anywhere())] : anywhere(), label: "탐색기 메뉴" });
  };
  const addressOf: Menus["address"] = (on, its, path, where) => (its === OWN ? [] : address(() => void copyAddress(on, its, [path], where), where));
  const place: Menus["place"] = (e, to, { name, cloud: where, no, go = () => x.go(to), rest = [] }) => {
    const folder = to.kind === "folder" ? to : undefined, root = folder?.pc === OWN ? ownRoot(folder.path) : "", items: Item[] = [];
    if (folder && folder.pc !== OWN) {
      const pinned = isPinned(folder);
      items.push(...addressOf(e.currentTarget, folder.pc, folder.path, where), { id: "pin", text: pinned ? "고정 해제" : "고정", sign: <Glyph of="pin" />, act: () => (pinned ? unpin(folder) : pinAt({ pc: folder.pc, path: folder.path, name })) });
    } else if (folder?.path === OWN + root) items.push({ id: "forget", text: "목록에서 빼기", sign: <Sign of="close" />, act: () => { if (spot.kind === "folder" && pc === OWN && ownRoot(spot.path) === root) x.go({ kind: "pc", pc: OWN }); void forget(root); } });
    e.preventDefault();
    setMenu(undefined);
    setSide({ at: atOf(e), label: folder ? "폴더 메뉴" : "탐색기 메뉴", items: [
      { id: "open", text: "열기", sign: <Sign of="open" />, no, act: go },
      { id: "window", text: "새 창으로 열기", sign: <Glyph of="browser" />, no, act: () => openExplorer(spotLink(to)) },
      { id: "two", text: "두 칸으로 열기", sign: <Glyph of="two" />, no, act: () => x.beside(to) },
      ...(rest.length ? ["line" as const, ...rest] : []), ...(items.length ? ["line" as const, ...items] : []), "line", again,
    ] });
  };
  // Everywhere else on the page, and in its windows: never the menu of the browser.
  const other = useEffectEvent((e: MouseEvent) => {
    const on = e.target instanceof Element ? e.target : document.body;
    if (e.defaultPrevented || on.closest(TYPED)) return;
    e.preventDefault();
    if (on.closest("[role=menu]")) return;
    const text = getSelection(), dialog = on.closest("dialog"), link = on.closest<HTMLAnchorElement>("a[href]");
    const some: Items = text && !text.isCollapsed && text.containsNode(on, true) ? [{ id: "text", text: "선택한 글자 복사", sign: <Sign of="copy" />, act: () => { const words = String(text); void toClipboard(words).then((done) => explain(on as HTMLElement, done ? "복사됨" : "복사 실패", 1500, undefined, !done)); } }] : [];
    if (link) some.push({ id: "open", text: "열기", sign: <Sign of="open" />, act: () => link.click() }, { id: "window", text: "새 창으로 열기", sign: <Glyph of="browser" />, act: () => void window.open(link.href, "_blank", "noopener") });
    if (dialog) {
      setMenu(undefined);
      return setSide({ at: atOf(e), label: "탐색기 메뉴", inside: dialog, items: [...some, ...(some.length ? ["line" as const] : []), { id: "close", text: "닫기", sign: <Sign of="close" />, act: () => dialog.querySelector<HTMLElement>("header > button")?.click() }] });
    }
    if (some.length || !page || !on.closest("[data-ground], aside, footer")) return show(e, some);
    setSide(undefined);
    setMenu({ at: atOf(e), entry: on.closest("aside") ? chosen[0] : undefined, here });
  });
  useEffect(() => {
    const press = (e: MouseEvent) => other(e);
    addEventListener("contextmenu", press);
    return () => removeEventListener("contextmenu", press);
  }, []);

  const does = (what: ExploreDo, text: React.ReactNode, sign: React.ReactNode, key: string, act: () => void): Item => ({ id: what, text, sign, keys: key, no: acts.why(what), bad: what === "delete", act });
  const cut = (text: string) => does("move", text, <Glyph of="cut" />, "Ctrl+X", acts.cut), copy = (text: string) => does("copy", text, <Sign of="copy" />, "Ctrl+C", acts.copy);
  const rename = () => does("rename", "이름 바꾸기", <Glyph of="pen" />, "F2", acts.rename), remove = (text: string) => does("delete", text, <Sign of="remove" />, "Delete", acts.remove);
  const properties: Item = { id: "about", text: "속성", sign: <Sign of="report" />, keys: "Alt+Enter", act: about };
  const radio = (id: string, text: string, on: boolean, act: () => void): Item => ({ id, text, on, sign: on && <Sign of="check" />, act });

  const { order, group, view } = x, again: Item = { id: "again", text: "새로 고침", sign: <Glyph of="redo" />, keys: "F5", act: x.refresh }, back: Item = { id: "undo", text: its.undo.text, sign: <Glyph of="undo" />, keys: "Ctrl+Z", no: its.undo.why, act: its.undo.go };
  function looks(): Item[] {
    return [
      { id: "view", text: "보기", sign: <Sign of="lines" />, more: VIEWS.flatMap(([id, text, , letter]): Items => [...(id === "eggs" ? ["line" as const] : []), { id, text, letter, on: view === id, sign: view === id && <Dot />, act: () => x.setView(id) }]) },
      { id: "sort", text: "정렬 기준", sign: <Glyph of="sort" />, more: [...SORTS.map(([id, text]) => radio(id, text, order.sort === id, () => x.setOrder({ ...order, sort: id }))), "line", radio("up", "오름차순", !order.down, () => x.setOrder({ ...order, down: false })), radio("down", "내림차순", order.down, () => x.setOrder({ ...order, down: true }))] },
    ];
  }
  // What can be done wherever the page is.
  function anywhere(): Items {
    return [
      { id: "back", text: "뒤로", sign: <Glyph of="back" />, no: x.canBack ? "" : "이전 화면 없음", act: x.back }, { id: "forward", text: "앞으로", sign: <Glyph of="fwd" />, no: x.canForward ? "" : "다음 화면 없음", act: x.forward }, { id: "up", text: "위로", sign: <Sign of="up" />, no: spot.kind === "home" ? "맨 위" : "", act: x.up },
      "line", ...looks(), "line", back, "line", again,
    ];
  }
  function forRoom(): Items {
    const all: Items = [
      { id: "new", text: "새 폴더", sign: <Glyph of="newf" />, no: page?.make, act: newFolder },
      ...looks(),
      { id: "group", text: "분류 방법", sign: <Sign of="cards" />, more: GROUPS.map(([id, text]) => radio(id, text, group === id, () => x.setGroup(id))) },
      again,
      "line", { id: "paste", text: "붙여넣기", sign: <Glyph of="paste" />, keys: "Ctrl+V", no: acts.why("paste"), act: () => acts.paste() }, back,
      "line", { id: "make", text: "새로 만들기", sign: <Sign of="add" />, more: [{ id: "folder", text: "폴더", sign: <Glyph of="newf" />, no: page?.make, act: newFolder }] },
      "line", properties,
    ];
    return pc === OWN ? [...all.slice(1, 5), "line", properties] : all;
  }
  // What the bubble of its egg on the dashboard can do besides, with the same windows.
  function asEgg(one: ExploreEntry): Items {
    const { file } = one, card = x.jobs.find((job) => job.id === file?.card.id && (job.pc ?? "") === (file?.guest ?? pc));
    if (!file || isOut(one)) return []; // in a store none of them can be done with it
    const none = card ? "" : "백업 카드 없음", egg = eggOf(pc, one), known = !file.copy && !file.guest && !!file.at;
    const carry = (way: Way) => void (way === "move" ? trace({ pc, title: page?.name ?? "", files: [{ entry: one }] }) : Promise.resolve(async () => shut(COPIED))).then((keep) => setShown({ kind: "carry", pc, way, egg: { ...egg, job: card ?? egg.job, at: file.at }, keep }));
    return [
      { id: "test", text: "복원 테스트", sign: <Sign of="restore" />, no: none || noDrill({ known }), act: () => setShown({ kind: "test", pc, job: file.card.id, at: file.at!, source: { place: file.place, name: file.name } }) },
      "line", { id: "keep-move", text: "영구 저장소로 이동", sign: <Sign of="open" />, no: none || acts.why("move"), act: () => carry("move") }, { id: "keep-copy", text: "영구 저장소에 복사", sign: <Sign of="copy" />, no: none || acts.why("copy"), act: () => carry("copy") },
    ];
  }
  function forOne(one: ExploreEntry): Items {
    const { file } = one, opens: Item[] = [{ id: "open", text: "열기", sign: <Sign of="open" />, keys: "Enter", act: () => openEntry(x, pc, one) }, { id: "two", text: "두 칸으로 열기", sign: <Glyph of="two" />, act: () => x.beside({ kind: "folder", pc, path: one.path }) }];
    if (pc === OWN) return one.folder ? [...opens, "line", properties] : [properties];
    if (page?.zip) return [...(one.folder ? opens : []), out(), copy("복사"), ...address(copyChosen, undefined, "Ctrl+Shift+C").filter(() => !cloud), "line", properties];
    const no = packWhy(one), look: Items = no === undefined ? [] : [{ id: "open", text: "열어 보기", sign: <Sign of="open" />, keys: "Enter", no, act: () => openEntry(x, pc, one) }, "line"];
    if (!one.folder) return [...look, cut("잘라내기"), copy("복사"), ...address(copyChosen, cloud, "Ctrl+Shift+C"), ...fetching(), ...(file ? [comparing()] : []), "line", rename(), ...(file ? [{ id: "restore", text: "복원 방법", sign: <Sign of="restore" />, no: x.jobs.some((job) => job.id === file.card.id) ? "" : "백업 카드 없음", act: () => setShown({ kind: "restore", pc, job: file.card.id }) } satisfies Item] : []), ...asEgg(one), "line", remove("삭제"), "line", properties];
    const stored = !!page?.store, folder = { path: one.path, name: one.name };
    return [
      ...opens,
      "line", { id: "new", text: "안에 새 폴더", sign: <Glyph of="newf" />, no: !may("edit") ? "권한 없음" : page?.cloud && !one.store ? page.make : "", act: () => folderIn(folder) },
      ...(stored || one.store ? [] : [{ id: "store", text: "저장소로 설정", sign: <Sign of="folder" />, no: !may("admin") ? "권한 없음" : page?.cloud ? page.into : "", act: () => storeOf(folder) } satisfies Item]),
      "line", cut("잘라내기"), copy("복사"), ...address(copyChosen, cloud, "Ctrl+Shift+C"), ...(stored || one.take !== undefined ? [{ id: "paste", text: "이 폴더에 붙여넣기", sign: <Glyph of="paste" />, no: acts.why("paste", one.path), act: () => acts.paste(one.path) } satisfies Item] : []), rename(),
      "line", remove("삭제"), "line", properties,
    ];
  }
  const out = (n = 1): Item => ({ id: "out", text: n > 1 ? `${n}개 꺼내기` : "꺼내기", sign: <Glyph of="out" />, no: acts.whyOut(), act: acts.takeOut });
  const forMany = (n: number): Items => pc === OWN ? [properties] : page?.zip ? [out(n), copy(`${n}개 복사`), "line", properties] : [cut(`${n}개 잘라내기`), copy(`${n}개 복사`), ...address(copyChosen, cloud, "Ctrl+Shift+C"), ...fetching(), ...(n === 2 ? [comparing()] : []), "line", remove(`${n}개 삭제`), "line", properties];

  // It belongs to the folder that it was opened in.
  const now = menu?.here === here ? menu : undefined, items = !now ? [] : !now.entry ? forRoom() : chosen.length > 1 ? forMany(chosen.length) : forOne(chosen[0] ?? now.entry);
  const close = () => setShown(undefined), job = shown?.kind === "restore" || shown?.kind === "test" ? x.jobs.find((one) => one.id === shown.job) : undefined;
  // What stands outside of an open window cannot be pressed: its menu is in it.
  const sideMenu = side && <Menu key={`${side.at.left} ${side.at.top}`} items={side.items} at={side.at} label={side.label} onClose={() => setSide(undefined)} />;
  return {
    open, place, show, address: addressOf, newFolder, about, setStore, compare, whyCompare: whyNotTwo,
    shown: <>
      {now && <Menu key={`${now.at.left} ${now.at.top} ${now.entry?.path ?? ""}`} items={items} at={now.at} label={now.entry ? "파일 메뉴" : "폴더 메뉴"} onClose={() => setMenu(undefined)} />}
      {side && (side.inside ? createPortal(sideMenu, side.inside) : sideMenu)}
      {shown?.kind === "folder" && <NewFolder x={x} pc={shown.pc} into={shown.into} onMade={(made) => { if (idOf(shown.pc, shown.into.path) === here) pane.choose([made.path]); }} onClose={close} />}
      {shown?.kind === "about" && <About x={x} pc={shown.pc} path={shown.path} its={shown.its} way={shown.way} onClose={close} />}
      {shown?.kind === "compare" && <Suspense><Compare x={x} pc={shown.pc} path={shown.path} its={shown.its} onClose={close} /></Suspense>}
      {shown?.kind === "store" && <SetStore x={x} pc={shown.pc} folder={shown.folder} onClose={close} />}
      {job && shown?.kind === "restore" && <Outside><Suspense><Restore job={job} onClose={close} /></Suspense></Outside>}
      {(shown?.kind === "test" || shown?.kind === "carry") && <Outside><StorePcs value={x.pcs}><Depots value={x.depots}><Suspense>
        {shown.kind === "carry" ? <Carry egg={shown.egg} way={shown.way} live={x.jobs.find((one) => one.id === shown.egg.job.id)} onDone={(good) => { const { keep } = shown; x.refresh(); if (!good || !keep) return; setShown({ ...shown, keep: undefined }); void keep().then(x.refresh); }} onClose={(went) => { if (went && shown.keep) shut(shown.way === "move" ? LOST : COPIED); close(); }} />
          : job && <DrillWindow job={job} list={x.pcs.filter((one) => one.id === shown.pc)} file={shown.at} source={shown.source} onWrong={(e) => explain(document.body, (e as Error).message)} onClose={close} />}
      </Suspense></Depots></StorePcs></Outside>}
    </>,
  };
}
