import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { inZip, zipOf } from "@/lib/explore-path";
import type { ExploreFound, ExploreRoots } from "@/lib/explore-types";
import type { JobView } from "@/lib/types";
import { tr } from "@/i18n";
import { ask } from "../ask";
import { useLive } from "../live";
import { OWN } from "../me";
import { Sign } from "../Icon";
import TransferToast from "../TransferToast";
import { useWith } from "../virtual-line";
import { useActs } from "./acts";
import Address from "./Address";
import { accountsOf, marked, settled } from "./clouds";
import type { Cols } from "./Columns";
import Details from "./Details";
import Drives from "./Drives";
import DropIn from "./DropIn";
import Edge, { type Wide, widths } from "./Edge";
import styles from "./Explorer.module.css";
import { EditCheck, Editing } from "./EditCheck";
import Eggs from "./Eggs";
import Foot from "./Foot";
import Home from "./Home";
import Icons from "./Icons";
import { readLink, type Spot, spotLink } from "./link";
import List from "./List";
import { useMenus } from "./menus";
import { isShut, useOwn } from "./own";
import Own from "./OwnFolders";
import { type First, type Order, usePane } from "./pane";
import { type Explorer as Its, type Group, packWhy, type Roots, Shared, useExplorer, type View } from "./state";
import Tools from "./Tools";
import Tree from "./Tree";
import Two from "./Two";

const KEY = "explorer"; // how it was left, in this browser
type Left = { view: View; order: Order; group: Group; details: boolean; trees: boolean; wide: Wide; cols: Cols };
const USUAL: Left = { view: "list", order: { sort: "name", down: false }, group: "none", details: true, trees: false, wide: {}, cols: {} };
const left = (): Left => { try { return { ...USUAL, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Left>) }; } catch { return USUAL; } };

type At = { nth: number; spot: Spot; other?: Spot }; // in the history of the browser. other: of the second half
const NONE: JobView[] = [];
const HOME: Spot = { kind: "home" };
const START = readLink(location.search, location.hash);

export default function Explorer() {
  const { pcs: real, jobs, depots, problem: lost } = useLive();
  const { list: pcs, jobs: cards, depots: kept } = useWith(real.list, jobs, depots);
  const pcName = useCallback((id: string) => (id === OWN ? tr("브라우저 PC") : pcs.find((pc) => pc.id === id)?.name ?? "PC"), [pcs]), chosen = useOwn();

  // Where it is. The browser keeps the way, so that its own buttons and those of the page do the same.
  const [at, setAt] = useState<At>({ nth: 0, spot: START.spot }), [last, setLast] = useState(0);
  const [first, setFirst] = useState<First>();
  useEffect(() => {
    history.replaceState({ nth: 0, spot: START.spot } satisfies At, "", location.href);
    const moved = (e: PopStateEvent) => { if ((e.state as At | null)?.spot) setAt(e.state as At); };
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, []);
  const [edit, setEdit] = useState(false);
  const [how, setHow] = useState(left), [second, setSecond] = useState(false), two = how.view === "two"; // second: the other half is worked in
  const go = useCallback((spot: Spot, chosen?: string) => {
    if (spot.kind === "folder" && chosen) setFirst({ path: spot.path, chosen });
    const other = two && second;
    if (spotLink(spot) === spotLink((other ? at.other : at.spot) ?? { kind: "home" })) return;
    const next = { ...at, nth: at.nth + 1, [other ? "other" : "spot"]: spot };
    history.pushState(next, "", spotLink(next.spot));
    setLast(next.nth);
    setAt(next);
  }, [at, two, second]);
  // In the half that is not worked in; the other view becomes the one with two halves.
  const beside = (spot: Spot) => {
    const next = { ...at, nth: at.nth + 1, [two && second ? "spot" : "other"]: spot };
    history.pushState(next, "", spotLink(next.spot));
    setLast(next.nth);
    setAt(next);
    if (!two) { setSecond(false); change({ view: "two" }); }
  };

  // A file or a card that the dashboard asked for: the folder that it lies in opens, and it is chosen there.
  const [sought, setSought] = useState(START.sought), [missed, setMissed] = useState("");
  const known = pcs.length > 0;
  useEffect(() => {
    if (!sought || !known) return;
    let gone = false;
    const { pc, open, ...body } = sought;
    ask<ExploreFound>("/api/explore/find", "POST", body, pc).then(({ path, entry }) => {
      if (gone) return;
      const into = !open || !entry ? undefined : entry.file?.shape === "folder" ? entry.path : packWhy(entry) === "" ? inZip(entry.path) : undefined, spot: Spot = { kind: "folder", pc, path: into ?? path };
      if (into === undefined) setFirst({ path, chosen: entry?.path });
      history.replaceState({ nth: 0, spot } satisfies At, "", spotLink(spot));
      setAt({ nth: 0, spot });
      setSought(undefined);
    }, (e: Error) => { if (!gone) { setMissed(e.message); setSought(undefined); } });
    return () => { gone = true; };
  }, [sought, known]);

  // The stores and disks of each PC that was opened.
  const [roots, setRoots] = useState<Record<string, Roots>>({});
  const asking = useRef(new Set<string>());
  const wantRoots = useCallback((pc: string, again = false) => {
    if (asking.current.has(pc) && !again) return;
    asking.current.add(pc);
    setRoots((was) => ({ ...was, [pc]: { ...was[pc], busy: true } }));
    ask<ExploreRoots>("/api/explore/roots", "GET", undefined, pc).then(
      (its) => setRoots((was) => ({ ...was, [pc]: { roots: its, busy: false } })),
      (e: Error) => setRoots((was) => ({ ...was, [pc]: { ...was[pc], problem: e.message, busy: false } })));
  }, []);
  // What is really open, and who is asked for it.
  const accounts = accountsOf(pcs, (pc) => roots[pc]), shown = settled(accounts, pcs, at.spot), other = at.other && settled(accounts, pcs, at.other);
  const change = useCallback((next: Partial<Left>) => setHow((was) => {
    const now = { ...was, ...next };
    try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* until the page closes */ }
    return now;
  }), []);
  const here = shown.kind === "home" ? undefined : shown.pc, online = pcs.find((pc) => pc.id === here)?.online;
  useEffect(() => { if (here !== undefined && online) wantRoots(here); }, [here, online, wantRoots]);
  // Groups stand together only when the lines come in their order.
  const order = useMemo<Order>(() => (how.group === "card" ? { sort: "card", down: how.order.down } : how.group === "day" ? { sort: "at", down: how.order.sort === "at" ? how.order.down : true } : how.order), [how.group, how.order]);
  // The second half begins with a permanent store, which takes what lies in the first one.
  const own = here === undefined ? undefined : roots[here]?.roots?.stores.find((one) => one.role === "permanent" && !one.no && !(shown.kind === "folder" && shown.path === one.path));
  const facing: Spot = other ?? (here === undefined ? HOME : own ? { kind: "folder", pc: here, path: own.path } : { kind: "pc", pc: here });
  const mine = usePane(shown, order, how.view === "eggs", two && second ? undefined : first);
  const others = usePane(two ? facing : HOME, order, false, two && second ? first : undefined);
  const one = { ...mine, page: marked(accounts, mine.pc, mine.page) }, another = { ...others, page: marked(accounts, others.pc, others.page) };
  const pane = two && second ? another : one, panes = two ? [one, another] : [one], spot = pane.spot;

  const { page } = pane, panePc = pane.pc, { again } = one, { again: againToo } = another;
  const up = () => { if (spot.kind === "folder") go(page?.up ? { kind: "folder", pc: panePc, path: page.up } : { kind: "pc", pc: panePc }, page?.zip?.path === page?.path ? zipOf(spot.path)?.zip : undefined); else if (spot.kind === "pc") go(HOME); };
  const refresh = useCallback(() => { again(); againToo(); for (const pc of asking.current) wantRoots(pc, true); dispatchEvent(new Event("explorer-refresh")); }, [again, againToo, wantRoots]);
  const x: Its = {
    pcs, jobs: cards ?? NONE, depots: kept, beside, pcName, rootsOf: (pc) => roots[pc], wantRoots, accounts, pane, panes, work: (nth) => setSecond(nth === 1), go, up, refresh,
    back: () => history.back(), forward: () => history.forward(), canBack: at.nth > 0, canForward: at.nth < last,
    view: how.view, setView: (view) => change({ view }), order, setOrder: (next) => change({ order: next, ...(how.group !== "none" && { group: "none" }) }),
    group: how.group, setGroup: (group) => change({ group }), details: how.details, setDetails: (details) => change({ details }), trees: how.trees, setTrees: (trees) => change({ trees }), wide: how.wide, setWide: (wide) => change({ wide }), cols: how.cols, setCols: (cols) => change({ cols }), edit, setEdit,
  };
  const acts = useActs(x), menus = useMenus(x, acts);

  return (
    <Shared.Provider value={{ ...x, acts, menus }}>
      <TransferToast />
      <main className={styles.page}>
        <Head lost={lost} />
        <Editing />
        {!two && <Address />}
        <Tools />
        {two ? <Two /> : <div className={styles.body} data-parts style={widths(how.wide)} data-home={shown.kind === "home" || undefined} data-details={(how.details && shown.kind === "folder") || undefined}>
          <Tree />
          <Edge of="tree" />
          <section className={styles.middle} data-ground="0" aria-label="폴더 내용">
            {sought ? <p className={styles.empty}>여는 중</p> : missed && shown.kind === "pc" ? <p className={styles.empty} role="alert">{missed}</p> : shown.kind === "home" ? <Home /> : isShut(shown, chosen) ? <Own spot={shown} /> : shown.kind === "pc" ? <Drives pc={shown.pc} /> : how.view === "eggs" ? <Eggs pane={pane} /> : how.view === "list" ? <List pane={pane} /> : <Icons key={how.view} pane={pane} view={how.view} />}
          </section>
          {how.details && shown.kind === "folder" && <><Edge of="details" /><Details /></>}
        </div>}
        {!two && <Foot pane={pane} />}
        {acts.shown}
        {menus.shown}
        <DropIn />
      </main>
    </Shared.Provider>
  );
}

function Head({ lost }: { lost: string }) {
  const { pcs } = useExplorer(), on = pcs.filter((pc) => pc.online).length, title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { document.title = title.current?.textContent ?? document.title; });
  return (
    <header className={styles.head}>
      <img src="/favicon.svg" width="34" height="34" alt="" />
      <h1 ref={title}>백업 파일 탐색기</h1>
      <span className={styles.gap} />
      {lost ? <span className={styles.lost} role="alert">{lost}</span> : <span className={styles.live}>{`PC ${on}대 연결됨`}</span>}
      <EditCheck />
      <a className={styles.soft} href="/"><Sign of="cards" />백업 대시보드</a>
    </header>
  );
}
