import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ExploreCloud, ExploreDrive, ExploreEntry, ExploreStore } from "@/lib/explore-types";
import { buttonState } from "../explain";
import { Sign } from "../Icon";
import { OWN } from "../me";
import StoreRole from "../StoreRole";
import styles from "./Explorer.module.css";
import { type Account, ownerOf, signed, storeAt } from "./clouds";
import { plain, type Root, useHere } from "./here";
import type { Spot } from "./link";
import { StoreMark } from "./Picture";
import { listOf, noOwn, useOwn } from "./own";
import { DropOwn, useChoose } from "./OwnFolders";
import type { Item } from "./Menu";
import PathName from "./PathName";
import Pins from "./Pins";
import { foldItem } from "./Section";
import { Disk, Folder, Glyph, type Mine } from "./signs";
import { useExplorer } from "./state";
import { cloudWord, storeTitle } from "./words";

// What the lines of one tree know of each other.
// round: counts how often everything was folded; all: for the menus, to unfold and fold everything.
type Its = Pick<ReturnType<typeof useHere>, "lines" | "mark" | "trail" | "press"> & { round: number; all: Item[] };
const Here = createContext<Its | undefined>(undefined);
// A line makes itself known as long as it is drawn, and hears whether it is the one that is marked.
function useLine(level: number, { root, spot, group }: { root?: string; spot?: Spot; group?: string }) {
  const its = useContext(Here)!, id = useId(), { lines } = its, pc = spot && spot.kind !== "home" ? spot.pc : undefined, path = spot?.kind === "folder" ? spot.path : undefined, kind = spot?.kind;
  useLayoutEffect(() => lines.add(id, { level, root, group, spot: kind && (kind === "home" ? { kind } : kind === "pc" ? { kind, pc: pc! } : { kind, pc: pc!, path: path! }) }), [lines, id, level, root, group, kind, pc, path]);
  return { mark: its.mark?.line === id ? (its.mark.exact ? "at" : "above") : undefined, press: () => spot && its.press(id, spot, root) };
}

// A store that is the whole account stands in its line, the others below it.
const innerOf = ({ stores, drive, pc }: Account) => stores.filter((one) => one.pc !== pc || one.store.path !== drive.path);
// Among the PCs that are folded: the clouds of all of them, and the stores of one.
const CLOUDS = " clouds", storesOf = (pc: string) => `${pc} stores`;
// At the left: the start page, what was pinned, below it every PC with its disks and then its stores, and at the end the clouds of all of them, each account once.
export default function Tree() {
  const x = useExplorer(), { pcs, pane, rootsOf, wantRoots, menus, accounts } = x;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set()), [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const here = pane.spot.kind === "home" ? undefined : pane.spot.pc, only = pcs.length === 1 ? pcs[0]?.id : undefined;
  // The PC that is looked at is open until it is folded.
  const isOpen = (id: string) => !shut.has(id) && (open.has(id) || id === here || id === only || (!pcs.find((pc) => pc.id === id)?.id && id === ""));
  const turn = (id: string, to: boolean) => {
    setOpen((was) => { const next = new Set(was); if (to) next.add(id); else next.delete(id); return next; });
    setShut((was) => { const next = new Set(was); if (to) next.delete(id); else next.add(id); return next; });
  };
  // Also of a folded PC: its clouds are shown below.
  const wanted = pcs.filter((pc) => pc.online).map((pc) => pc.id).join("\n"), some = pcs.some((pc) => pc.online);
  useEffect(() => { if (some) for (const id of wanted.split("\n")) wantRoots(id); }, [wanted, some, wantRoots]);

  const own = useOwn() ?? [];
  const roots: Root[] = [
    ...pcs.flatMap((pc) => { const its = rootsOf(pc.id)?.roots; return [...(its?.drives ?? []).filter((one) => !one.cloud).map((one) => ({ key: driveKey(pc.id, one.path), pc: pc.id, path: one.path })), ...localOf(its?.stores).map((one) => ({ key: storeKey(pc.id, one.path), pc: pc.id, path: one.path, group: storesOf(pc.id) }))]; }),
    ...accounts.flatMap((one) => {
      const top: Root = { key: one.key, pc: one.pc, path: one.drive.path, group: CLOUDS }, below = { group: CLOUDS, over: top };
      return [top, ...one.all.filter(({ pc }) => pc !== one.pc).map(({ pc, drive }) => ({ key: `${one.key} ${pc}`, pc, path: drive.path, ...below })), ...innerOf(one).map(({ pc, store }) => ({ key: storeKey(pc, store.path), pc, path: store.path, ...below }))];
    }),
    ...own.map((one) => ({ key: OWN + one.id, pc: OWN, path: OWN + one.id })),
  ];
  const its = useHere(pane, Math.max(0, x.panes.indexOf(pane)), roots), { trail, mark } = its, line = mark?.line, way = trail?.key;
  // Who comes to a place finds its line unfolded and in sight.
  const [shown, setShown] = useState<string>();
  if (way !== shown) {
    setShown(way);
    const root = roots.find((one) => one.key === trail?.root);
    if (root?.group && shut.has(root.group)) turn(root.group, true);
    if (root && root.group !== CLOUDS && (root.pc === OWN ? shut.has(OWN) : !isOpen(root.pc))) turn(root.pc, true);
  }
  const [round, setRound] = useState(0), ids = pcs.map((pc) => pc.id), groups = [...ids.map(storesOf), CLOUDS, OWN];
  const all: Item[] = [
    { id: "unfold all", text: "전체 펼치기", sign: <Sign of="down" />, act: () => { setOpen(new Set(ids)); setShut(new Set()); } },
    { id: "fold all", text: "전체 접기", sign: <Glyph of="right" />, act: () => { setOpen(new Set()); setShut(new Set([...ids, ...groups])); setRound(round + 1); } },
  ];
  const nav = useRef<HTMLElement>(null);
  useEffect(() => { if (line) nav.current?.querySelector("[data-here]")?.scrollIntoView({ block: "nearest" }); }, [line]);
  return (
    <Here value={{ ...its, round, all }}><nav ref={nav} className={styles.tree} data-tree aria-label="폴더 목록" onContextMenu={(e) => { if (!e.isDefaultPrevented()) menus.show(e, all); }}>
      <Row level={0} spot={{ kind: "home" }} sign={<Glyph of="home" size={18} />} name="홈" />
      <Pins />
      <hr />
      {pcs.map((pc) => {
        const its = rootsOf(pc.id), on = isOpen(pc.id) && pc.online, stores = localOf(its?.roots?.stores), group = storesOf(pc.id);
        return (
          <div key={pc.id} className={styles.pc}>
            <Row level={0} spot={{ kind: "pc", pc: pc.id }} sign={<Sign of="pc" />} name={pc.name} strong open={pc.online ? on : undefined} onTurn={() => turn(pc.id, !on)} end={<small data-on={pc.online || undefined}>{pc.online ? "연결됨" : "연결 끊김"}</small>} />
            {on && its?.problem && <p className={styles.wrong} role="alert">{its.problem}</p>}
            {on && !its?.roots && !its?.problem && <p className={styles.wait}>여는 중</p>}
            {on && its?.roots?.drives.filter((one) => !one.cloud).map((drive) => <Drive key={drive.path} pc={pc.id} drive={drive} />)}
            {on && stores.length > 0 && <Group of={group} level={1} sign="stores" name="저장소" open={!shut.has(group)} onTurn={turn}>{stores.map((store) => <Store key={store.path} level={2} pc={pc.id} store={store} beside={stores} />)}</Group>}
          </div>
        );
      })}
      {accounts.length > 0 && <div className={styles.pc}>
        <Group of={CLOUDS} level={0} sign="cloud" name="클라우드" strong open={!shut.has(CLOUDS)} onTurn={turn}>{accounts.map((one) => <Cloud key={one.key} of={one} several={pcs.length > 1} />)}</Group>
      </div>}
      <Browser open={!shut.has(OWN)} onTurn={turn} />
    </nav></Here>
  );
}

// At the very end the PC that this browser runs on, with the folders that were chosen in it.
function Browser({ open, onTurn }: { open: boolean; onTurn: (of: string, to: boolean) => void }) {
  const { pcName, menus } = useExplorer(), all = useOwn() ?? [], pick = useChoose(), no = noOwn();
  const adds = (on: HTMLElement): Item[] => [{ id: "add", text: "폴더 열기", sign: <Sign of="add" />, no, act: () => pick(on) }];
  return (
    <div className={`${styles.pc} ${styles.own}`}>
      <Row level={0} spot={{ kind: "pc", pc: OWN }} sign={<Glyph of="browser" size={18} />} name={pcName(OWN)} strong open={open} onTurn={() => onTurn(OWN, !open)} end={<em>보기만</em>} rest={adds} />
      {open && all.map((one) => <Branch key={one.id} root={OWN + one.id} level={1} pc={OWN} path={OWN + one.id} sign={<Folder size={17} />} name={one.name} below={one.ok ? undefined : "다시 열기 필요"} shut={!one.ok} end={<DropOwn of={one} />} />)}
      {open && <div className={styles.row} style={{ paddingInlineStart: 21 }} onContextMenu={(e) => menus.show(e, adds(e.currentTarget), true)}><i /><button type="button" className={styles.to} data-add {...buttonState(no, "unavailable")} onClick={(e) => pick(e.currentTarget)}><Sign of="add" /><span><b>폴더 열기</b></span></button></div>}
    </div>
  );
}

const localOf = (stores: ExploreStore[] = []) => stores.filter((one) => !one.cloud);
const driveKey = (pc: string, path: string) => `drive ${pc} ${path}`, storeKey = (pc: string, path: string) => `store ${pc} ${path}`;
// A line that only holds stores together, and folds them away.
type Held = { of: string; level: number; sign: Mine; name: string; strong?: boolean; open: boolean; onTurn: (of: string, to: boolean) => void; children: React.ReactNode };
function Group({ of, level, sign, name, strong, open, onTurn, children }: Held) {
  const turn = () => onTurn(of, !open), { mark } = useLine(level, { group: of }), { menus } = useExplorer(), { all } = useContext(Here)!;
  return (
    <div data-stores={of}>
      <div className={styles.row} data-here={mark} data-strong={strong || undefined} style={{ paddingInlineStart: 4 + level * 17 }} onContextMenu={(e) => menus.show(e, [foldItem(open, turn), ...all], true)}>
        <button type="button" className={styles.turn} aria-expanded={open} aria-label={name} onClick={turn}><Glyph of="right" size={12} /></button>
        <button type="button" className={styles.to} onClick={turn}><Glyph of={sign} size={18} /><span><b>{name}</b></span></button>
      </div>
      {open && children}
    </div>
  );
}
// One account with everything in it: its stores at once, then what lies at its top.
function Cloud({ of: one, several }: { of: Account; several: boolean }) {
  const { pcName } = useExplorer(), { key, pc, drive, cloud, names, stores } = one, inner = innerOf(one), its = stores.find((a) => !inner.includes(a))?.store, owner = ownerOf(cloud, drive.label);
  return (
    <Branch root={key} level={1} pc={pc} path={drive.path} cloud={cloud} no={drive.no} sign={<StoreMark cloud={cloud} />} name={cloudWord(cloud)} role={its && <StoreRole copy={its.role === "permanent"} shared={its.shared} />} below={owner} spoken={!cloud.account && signed(cloud)} whose={several ? names.join(", ") : undefined} holds={inner.map((a) => storeKey(a.pc, a.store.path))}>
      {inner.map(({ pc: on, store }) => <Branch key={`${on} ${store.path}`} root={storeKey(on, store.path)} level={2} pc={on} path={store.path} cloud={cloud} no={store.no} sign={<Folder size={17} />} name={store.name} role={<StoreRole copy={store.role === "permanent"} shared={store.shared} />}
        whose={[names.length > 1 && pcName(on), !store.shared && store.cards.map((card) => card.name).join(", ")].filter(Boolean).join(", ") || undefined} />)}
    </Branch>
  );
}
function Store({ level, pc, store, beside }: { level: number; pc: string; store: ExploreStore; beside: ExploreStore[] }) {
  return <Branch root={storeKey(pc, store.path)} level={level} pc={pc} path={store.path} no={store.no} sign={<StoreMark />} name={storeTitle(store)} others={beside.map(storeTitle)} role={<StoreRole copy={store.role === "permanent"} shared={store.shared} />} />;
}
const Drive = ({ pc, drive }: { pc: string; drive: ExploreDrive }) => <Branch root={driveKey(pc, drive.path)} level={1} pc={pc} path={drive.path} no={drive.no} sign={<Disk size={18} />} name={drive.label ? `${drive.label} (${drive.name})` : drive.name} />;

const FAR = 3000; // folders of one that are read on the way to the one that is open
// A folder in the tree. What is in it is read when it is unfolded.
type Limb = { root: string; level: number; pc: string; path: string; cloud?: ExploreCloud; name: string; others?: string[]; sign: React.ReactNode; role?: React.ReactNode; below?: string; spoken?: boolean; whose?: string; no?: string; shut?: boolean; end?: React.ReactNode; holds?: string[]; children?: React.ReactNode }; // shut: it cannot be unfolded now; children, holds: the stores that stand before its folders, and the keys of them
function Branch({ level, pc, path, cloud, no, shut, root, holds = [], children, ...rest }: Limb) {
  const { accounts } = useExplorer();
  const [open, setOpen] = useState(false), [inside, setInside] = useState<{ folders?: ExploreEntry[]; next?: string; problem?: string }>({});
  const read = useCallback(async (after?: string) => {
    try {
      const page = await listOf(pc, { path, after }), folders = page.entries.filter((one) => one.folder);
      // Folders come first: a page that ends with a file had the last of them.
      const next = page.next && page.entries.at(-1)?.folder ? page.next : undefined;
      setInside((was) => ({ folders: after ? [...(was.folders ?? []), ...folders] : folders, next }));
    } catch (e) { setInside((was) => ({ ...was, problem: (e as Error).message })); }
  }, [pc, path]);
  useEffect(() => {
    if (!open) return;
    const again = () => void read();
    addEventListener("explorer-refresh", again);
    return () => removeEventListener("explorer-refresh", again);
  }, [open, read]);
  useEffect(() => { if (!open) return; const soon = setTimeout(() => void read(), 0); return () => clearTimeout(soon); }, [open, read]);
  // It lies above the place that was come to.
  const { trail, round } = useContext(Here)!, passed = !no && !shut && trail && (trail.root === root ? trail.above.has(plain(path)) : holds.includes(trail.root)) ? trail : undefined, [came, setCame] = useState<string>();
  if (passed?.key !== came) { setCame(passed?.key); if (passed) setOpen(true); }
  // What leads there can stand further down than what was read so far.
  const { folders, next } = inside, far = open && next && folders && folders.length < FAR && passed?.root === root && !folders.some((one) => { const its = plain(one.path); return passed.above.has(its) || its === passed.at; }) ? next : undefined;
  useEffect(() => { if (!far) return; const soon = setTimeout(() => void read(far), 0); return () => clearTimeout(soon); }, [far, read]);
  const [folded, setFolded] = useState(round);
  if (folded !== round) { setFolded(round); setOpen(false); }
  const turn = () => setOpen(!open);
  return (
    <>
      <Row root={root} level={level} spot={{ kind: "folder", pc, path }} cloud={cloud} no={no} open={no || shut ? undefined : inside.folders && !inside.folders.length && !holds.length ? undefined : open} onTurn={turn} {...rest} />
      {open && children}
      {open && inside.problem && <p className={styles.wrong} role="alert">{inside.problem}</p>}
      {open && inside.folders?.map((one) => {
        const store = cloud && storeAt(accounts, pc, one);
        return store && holds.length ? null : <Branch key={one.path} root={root} level={level + 1} pc={pc} path={one.path} cloud={cloud} sign={<Folder size={17} />} name={one.name} role={store && <StoreRole copy={store.role === "permanent"} shared={store.shared} />} />;
      })}
      {open && inside.next && <button type="button" className={styles.next} onClick={() => void read(inside.next)}>더 보기</button>}
    </>
  );
}

// One line of the tree, for the favourites too. spoken: what stands below is a word of the page, and no name; others: the name is a path, and these are the ones beside it; open: undefined when nothing is below it.
type Line = { root?: string; level: number; spot: Spot; cloud?: ExploreCloud; sign: React.ReactNode; name: string; others?: string[]; role?: React.ReactNode; below?: string; spoken?: boolean; whose?: string; end?: React.ReactNode; strong?: boolean; no?: string; open?: boolean; onTurn?: () => void; rest?: (on: HTMLElement) => Item[] };
export function Row({ root, level, spot, cloud, sign, name, others, role, below, spoken, whose, end, strong, no, open, onTurn, rest }: Line) {
  const { go, acts, menus } = useExplorer(), { mark, press } = useLine(level, { root, spot }), { all } = useContext(Here)!, to = () => { press(); go(spot); };
  return (
    <div className={styles.row} data-here={mark} data-strong={strong || undefined} style={{ paddingInlineStart: 4 + level * 17 }} {...(spot.kind === "folder" && acts.mark(spot.pc, spot.path, true))} 
      onContextMenu={(e) => { const own = rest?.(e.currentTarget) ?? []; menus.place(e, spot, { name, cloud, go: to, rest: [...own, ...(own.length && onTurn ? ["line" as const] : []), ...(open === undefined || !onTurn ? [] : [foldItem(open, onTurn), ...all])] }); }}>
      {open === undefined ? <i /> : <button type="button" className={styles.turn} aria-expanded={open} aria-label={name} onClick={onTurn}><Glyph of="right" size={12} /></button>}
      <button type="button" className={styles.to} data-role={role ? "" : undefined} aria-current={mark === "at" ? "page" : undefined} title={no} onClick={to} onDoubleClick={onTurn}>
        {sign}<span>{others ? <PathName path={name} others={others} /> : <b data-keep={spot.kind !== "home" || undefined}>{name}</b>}{role}{below && <small data-keep={!spoken || undefined}>{below}</small>}{whose && <small data-keep title={whose}>{whose}</small>}</span>
      </button>
      {end}
    </div>
  );
}
