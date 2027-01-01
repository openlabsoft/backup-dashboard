import { useEffect } from "react";
import { bytes } from "../format";
import { OWN } from "../me";
import { buttonState } from "../explain";
import { Sign } from "../Icon";
import StoreRole from "../StoreRole";
import Details from "./Details";
import Drives from "./Drives";
import Drop, { type Choice } from "./Drop";
import Edge, { widths } from "./Edge";
import page from "./Explorer.module.css";
import Foot from "./Foot";
import Home from "./Home";
import List from "./List";
import type { Spot } from "./link";
import { cloudOf, ownerOf, signed } from "./clouds";
import { isShut, useOwn } from "./own";
import Own from "./OwnFolders";
import type { Pane } from "./pane";
import { StoreMark } from "./Picture";
import { Disk, Folder, Glyph } from "./signs";
import { Shared, useExplorer } from "./state";
import Tree from "./Tree";
import styles from "./Two.module.css";
import WayBox, { stepMenu } from "./WayBox";
import { cloudWord, storeTitle, sumOf } from "./words";

// Two folders side by side, with the buttons between them that send what is chosen in one of them to the other.
const ROOTS = 30; // PCs that are asked for their stores at once
export default function Two() {
  const x = useExplorer(), { panes, pane, pcs, wantRoots, acts, details } = x, right = panes[1] === pane;
  const online = pcs.filter((pc) => pc.online).slice(0, ROOTS).map((pc) => pc.id).join("\n"), some = pcs.length > 0;
  useEffect(() => { if (some) for (const id of online.split("\n")) wantRoots(id); }, [online, some, wantRoots]);
  const sum = sumOf(pane.chosen);
  return (
    <div className={styles.two} data-parts style={widths(x.wide)} data-details={details || undefined}>
      <Half nth={0} />
      <div className={styles.between} data-back={right || undefined}>
        <Edge of="half" />
        <button type="button" data-main {...buttonState(acts.whyOver(false), "unavailable")} onClick={() => acts.over(false)}><Sign of="copy" />복사<Glyph of={right ? "back" : "fwd"} /></button>
        <button type="button" {...buttonState(acts.whyOver(true), "unavailable")} onClick={() => acts.over(true)}><Sign of="open" />이동<Glyph of={right ? "back" : "fwd"} /></button>
        <p>{pane.chosen.length > 0 && <><b>{`${pane.chosen.length}개`}</b>{sum > 0 && <small>{bytes(sum)}</small>}</>}</p>
      </div>
      <Half nth={1} />
      {details && <><Edge of="details" /><Details /></>}
    </div>
  );
}

function Half({ nth }: { nth: number }) {
  const x = useExplorer(), its = x.panes[nth], on = its === x.pane, { spot } = its, own = useOwn();
  return (
    <section className={styles.half} data-ground={nth} data-on={on || undefined} aria-label={nth ? "오른쪽 칸" : "왼쪽 칸"} onPointerDownCapture={() => x.work(nth)} onFocusCapture={() => x.work(nth)}>
      <Title pane={its} />
      {spot.kind === "folder" && <Way pane={its} />}
      <div className={styles.inside} data-trees={x.trees || undefined} {...(x.trees && { "data-parts": "", style: widths(x.wide) })}>
        {x.trees && <Shared.Provider value={{ ...x, pane: its }}><Tree /></Shared.Provider>}
        {x.trees && <Edge of={nth ? "rtree" : "ltree"} />}
        <div className={page.middle}>{spot.kind === "home" ? <Home /> : isShut(spot, own) ? <Own spot={spot} /> : spot.kind === "pc" ? <Drives pc={spot.pc} /> : <List pane={its} slim />}</div>
      </div>
      <Foot pane={its} slim />
    </section>
  );
}

function Title({ pane: { spot, page: its, pc } }: { pane: Pane }) {
  const { pcName, pcs, rootsOf, go } = useExplorer(), store = its?.store, cloud = cloudOf(its), full = rootsOf(pc)?.roots?.stores.find((one) => one.path === store?.path), several = pcs.length > 1, own = useOwn() ?? [], mine = spot.kind !== "home" && spot.pc === OWN;
  const to = (id: string, text: React.ReactNode, sign: React.ReactNode, next: Spot, line?: boolean): Choice => ({ id, text, sign, line, act: () => go(next) });
  const choices = pcs.filter((one) => one.online).flatMap((one, i) => {
    const { stores = [], drives = [] } = rootsOf(one.id)?.roots ?? {};
    return [
      to(`pc ${one.id}`, <b data-keep>{one.name}</b>, <Sign of="pc" />, { kind: "pc", pc: one.id }, i > 0),
      ...stores.filter((its) => !its.no).map((its) => to(`${one.id} ${its.path}`, <>{its.cloud ? storeTitle(its) : <span data-keep>{storeTitle(its)}</span>} <StoreRole copy={its.role === "permanent"} shared={its.shared} />{its.cloud && <small data-keep={its.cloud.account ? true : undefined}>{its.cloud.account ?? "계정 모름"}</small>}</>, <StoreMark cloud={its.cloud} size={15} />, { kind: "folder", pc: one.id, path: its.path })),
      ...drives.filter((its) => !its.cloud && !its.no).map((its) => to(`${one.id} ${its.path}`, <span data-keep>{its.label ? `${its.label} (${its.name})` : its.name}</span>, <Disk size={16} />, { kind: "folder", pc: one.id, path: its.path })),
    ];
  }).concat([
    to("own", "브라우저 PC", <Glyph of="browser" />, { kind: "pc", pc: OWN }, true),
    ...own.map((one) => to(`own ${one.id}`, <span data-keep>{one.name}</span>, <Folder size={16} />, { kind: "folder", pc: OWN, path: OWN + one.id })),
  ]);
  return (
    <header className={styles.title}>
      {store || cloud ? <StoreMark cloud={cloud} size={24} /> : mine ? <Glyph of="browser" size={22} /> : spot.kind === "folder" ? <Disk size={24} /> : <Sign of="pc" />}
      <span><b data-keep={!cloud && spot.kind !== "home" ? true : undefined}>{spot.kind === "home" ? "홈" : cloud ? cloudWord(cloud) : store ? (full ? storeTitle(full) : store.name) : its?.way[0]?.name ?? pcName(pc)}</b>{cloud ? <small data-keep={cloud.account || !signed(cloud) ? true : undefined}>{ownerOf(cloud, its?.way[0]?.name)}</small> : spot.kind === "folder" && (several || mine) && <small data-keep>{pcName(pc)}</small>}</span>
      {store && <StoreRole copy={store.role === "permanent"} shared={store.shared} />}
      <i />
      <Drop label="위치 변경" choices={choices} arrow={false} end><Sign of="down" /><span>위치 변경</span></Drop>
    </header>
  );
}

function Way({ pane }: { pane: Pane }) {
  const { page: its, pc } = pane, { go, up, acts, menus, rootsOf } = useExplorer(), own = rootsOf(pc)?.roots?.stores.find((one) => one.path === its?.store?.path && !one.cloud), begin = Math.max(0, its?.way.findIndex((one) => one.path === its.store?.path) ?? 0), way = its?.way.slice(begin) ?? [];
  return (
    <div className={styles.way}>
      <button type="button" aria-label="위로" title="위로" onClick={up}><Sign of="up" /></button>
      <WayBox pane={pane}>{way.map((step, i) => <span key={step.path} className={page.step}>{i > 0 && <i><Glyph of="right" size={12} /></i>}<button type="button" {...acts.mark(pc, step.path, true)} {...stepMenu(menus, pane, step.path, step.name)} aria-current={i === way.length - 1 ? "page" : undefined} onClick={() => go({ kind: "folder", pc, path: step.path })}><span data-keep>{step.path === own?.path ? storeTitle(own) : step.name}</span></button></span>)}</WayBox>
    </div>
  );
}
