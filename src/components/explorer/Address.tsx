import { tr } from "@/i18n";
import { Sign } from "../Icon";
import { buttonState } from "../explain";
import { OWN } from "../me";
import StoreRole from "../StoreRole";
import styles from "./Explorer.module.css";
import { cloudOf, isAccount } from "./clouds";
import { StoreMark } from "./Picture";
import { Folder, Glyph, Zipped } from "./signs";
import type { Pane } from "./pane";
import { useExplorer } from "./state";
import WayBox, { stepMenu } from "./WayBox";

// Back, forward, up and read anew, the way to the folder that is open, and looking for something in it.
export default function Address() {
  const x = useExplorer(), { pane, pcName, go, acts } = x, { spot, page } = pane;
  const store = page?.store;
  const begin = store ? page!.way.findIndex((one) => one.path === store.path) : -1;
  return (
    <div className={styles.address}>
      <div className={styles.nav}>
        <button type="button" aria-label="뒤로" title="뒤로" {...buttonState(!x.canBack && "이전 화면 없음", "unavailable")} onClick={x.back}><Glyph of="back" /></button>
        <button type="button" aria-label="앞으로" title="앞으로" {...buttonState(!x.canForward && "다음 화면 없음", "unavailable")} onClick={x.forward}><Glyph of="fwd" /></button>
        <button type="button" aria-label="위로" title="위로" {...buttonState(spot.kind === "home" && "맨 위", "unavailable")} onClick={x.up}><Sign of="up" /></button>
        <button type="button" aria-label="새로 고침" title="새로 고침 (F5)" onClick={x.refresh}><Glyph of="redo" /></button>
      </div>
      <WayBox pane={pane}>
        {spot.kind === "home" ? <button type="button" onClick={() => go({ kind: "home" })} onContextMenu={(e) => x.menus.place(e, { kind: "home" }, { name: "" })} aria-current="page"><Glyph of="home" />홈</button> : (
          <button type="button" onClick={() => go({ kind: "pc", pc: spot.pc })} onContextMenu={(e) => x.menus.place(e, { kind: "pc", pc: spot.pc }, { name: "" })} aria-current={spot.kind === "pc" ? "page" : undefined}>{spot.pc === OWN ? <Glyph of="browser" /> : <Sign of="pc" />}<span data-keep>{pcName(spot.pc)}</span></button>
        )}
        {spot.kind === "folder" && page?.way.map((step, i) => (
          <span key={step.path} className={styles.step}>
            <i><Glyph of="right" size={12} /></i>
            <button type="button" {...acts.mark(spot.pc, step.path, true)} {...stepMenu(x.menus, pane, step.path, step.name)} aria-current={i === page.way.length - 1 ? "page" : undefined} onClick={() => go({ kind: "folder", pc: spot.pc, path: step.path })}>
              {i === begin || isAccount(step.path) && i === 0 ? <StoreMark cloud={cloudOf(page)} size={15} /> : step.path === page.zip?.path ? <Zipped size={16} /> : <Folder size={16} />}<span data-keep>{step.name}</span>
            </button>
            {i === begin && <StoreRole copy={store!.role === "permanent"} shared={store!.shared} />}
          </span>
        ))}
      </WayBox>
      {spot.kind === "folder" && <Find panes={[pane]} />}
    </div>
  );
}

// Looks in the folders of these panes, and with the button in all below them.
export function Find({ panes }: { panes: Pane[] }) {
  const { search } = panes[0], look = (next: Partial<typeof search>) => { for (const pane of panes) pane.look({ ...search, ...next }); }, text = panes.length > 1 ? "두 칸에서 찾기" : "이 폴더에서 찾기";
  return (
    <label className={styles.find}>
      <Sign of="search" />
      <input type="search" value={search.word} placeholder={tr(text)} aria-label={text} maxLength={100} onChange={(e) => look({ word: e.target.value })} />
      {search.word && <button type="button" aria-pressed={search.deep} onClick={() => look({ deep: !search.deep })}>하위 폴더</button>}
    </label>
  );
}
