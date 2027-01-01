import { useState } from "react";
import { buttonState, explain } from "../explain";
import { GITHUB } from "../github";
import { Sign } from "../Icon";
import { InstallPopup } from "../Install";
import { OWN } from "../me";
import styles from "./Home.module.css";
import type { Spot } from "./link";
import { choose, forget, type Mine, noOwn, ownRoot, reopen, useOwn } from "./own";
import Section from "./Section";
import { Folder, Glyph } from "./signs";
import { useExplorer } from "./state";

const spotOf = (id: string): Spot => ({ kind: "folder", pc: OWN, path: OWN + id });
// Chooses one more folder and opens it.
export function useChoose() {
  const { go } = useExplorer();
  return (on: HTMLElement) => void choose().then((mine) => { if (mine) go(spotOf(mine.id)); }, (e: Error) => explain(on, e.message, 2500, 420, true));
}
// From the list; the folder itself stays.
export function DropOwn({ of }: { of: Mine }) {
  const { go, pane: { spot } } = useExplorer();
  const act = () => { if (spot.kind === "folder" && spot.pc === OWN && ownRoot(spot.path) === of.id) go({ kind: "pc", pc: OWN }); void forget(of.id); };
  return <button type="button" className={styles.pin} data-pinned="no" aria-label="목록에서 빼기" title="목록에서 빼기" onClick={(e) => { e.stopPropagation(); act(); }}><Sign of="close" /></button>;
}

// The folders of the PC in front of the person that were chosen for this page. spot: of one that has to be opened again it is where to go then.
export default function Own({ spot }: { spot: Spot }) {
  const { go, refresh, menus } = useExplorer(), all = useOwn(), pick = useChoose(), no = noOwn(), [installs, setInstalls] = useState(false);
  const open = async (one: Mine) => { if (!(await reopen(one))) return; const here = spot.kind === "folder" && ownRoot(spot.path) === one.id; if (here) refresh(); else go(spotOf(one.id)); };
  if (!all) return <p className={styles.none}>여는 중</p>;
  return (
    <div className={styles.home}>
      <Section id="own" title="연 폴더" count={all.length}>
        <div className={styles.cards}>
          {all.map((one) => (
            <div key={one.id} className={styles.favourite} data-now={(spot.kind === "folder" && ownRoot(spot.path) === one.id) || undefined} onContextMenu={(e) => menus.place(e, spotOf(one.id), { name: one.name, go: () => void open(one) })}>
              <button type="button" onClick={() => void open(one)}><Folder size={42} /><span><b data-keep title={one.name}>{one.name}</b>{!one.ok && <small className={styles.again}><Glyph of="redo" size={13} />다시 열기</small>}</span></button>
              <DropOwn of={one} />
            </div>
          ))}
          <button type="button" className={styles.choose} {...buttonState(no, "unavailable")} onClick={(e) => pick(e.currentTarget)}><Sign of="add" /><span><b>폴더 열기</b>{no && <small>{no}</small>}</span></button>
        </div>
      </Section>
      <p className={styles.helps}><Sign of="bring" /><span><b>드라이브 전체를 보려면 이 PC에 대시보드 설치</b></span><button type="button" aria-haspopup="dialog" onClick={() => setInstalls(true)}>설치 방법</button><a href={GITHUB} target="_blank" rel="noopener noreferrer"><Sign of="open" />깃허브</a></p>
      {installs && <InstallPopup onClose={() => setInstalls(false)} />}
    </div>
  );
}
