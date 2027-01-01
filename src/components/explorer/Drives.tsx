import type { ExploreCloud, ExploreDrive, ExploreStore } from "@/lib/explore-types";
import { buttonState } from "../explain";
import { bytes } from "../format";
import StoreRole from "../StoreRole";
import styles from "./Home.module.css";
import { liesIn, ownerOf } from "./clouds";
import { StoreMark } from "./Picture";
import Section from "./Section";
import { useExplorer } from "./state";
import { cloudWord, storeTitle } from "./words";

const FULL = 0.9; // used: from there on the bar is red
type Its = Pick<ExploreDrive, "name" | "path" | "total" | "free" | "used" | "no"> & { title: string; cloud?: ExploreCloud; below?: string; stores: ExploreStore[] };

// Every disk with the stores on it: a store belongs to the one whose name begins its folder, the longest where several do.
function disksOf(drives: ExploreDrive[], stores: ExploreStore[]): Its[] {
  const disks = drives.filter((one) => !one.cloud), low = (text: string) => text.toLowerCase().replaceAll("/", "\\");
  const diskOf = ({ at }: ExploreStore) => disks.filter(({ name }) => low(at).startsWith(low(name))).sort((a, b) => b.name.length - a.name.length)[0];
  const by = Map.groupBy(stores.filter((one) => !one.cloud), diskOf);
  return disks.map((one) => ({ ...one, title: one.label ? `${one.label} (${one.name})` : one.name, stores: by.get(one) ?? [] }));
}
// Every cloud account once, with the stores in it. One that is known only by a store stands for itself.
function cloudsOf(drives: ExploreDrive[], stores: ExploreStore[]): Its[] {
  const clouds: (Its & { cloud: ExploreCloud })[] = drives.flatMap((one) => (one.cloud ? [{ ...one, cloud: one.cloud, title: cloudWord(one.cloud), below: ownerOf(one.cloud, one.label ?? one.name), stores: [] }] : []));
  for (const store of stores) {
    const { cloud } = store, its = cloud && clouds.find((one) => liesIn(store, one));
    if (its) its.stores.push(store);
    else if (cloud) clouds.push({ ...store, cloud, title: cloudWord(cloud), below: ownerOf(cloud, store.at), stores: [store] });
  }
  return clouds;
}

// The disks and clouds of a PC, with how full they are.
export default function Drives({ pc }: { pc: string }) {
  const x = useExplorer(), its = x.rootsOf(pc), online = x.pcs.find((one) => one.id === pc)?.online, roots = its?.roots;
  if (!roots) return <p className={styles.none} role={its?.problem ? "alert" : undefined}>{its?.problem ?? (online === false ? "연결 끊김" : "여는 중")}</p>;
  const disks = disksOf(roots.drives, roots.stores), clouds = cloudsOf(roots.drives, roots.stores);
  // Who may look only at the stores has no disks here.
  const folders: Its[] = roots.whole ? [] : roots.stores.filter((one) => !one.cloud).map((one) => ({ ...one, title: storeTitle(one), stores: [one] }));
  const part = (id: string, title: string, all: Its[]) => all.length > 0 && <Section id={id} title={title} count={all.length}><div className={styles.cards}>{all.map((one) => <Room key={one.path} pc={pc} of={one} />)}</div></Section>;
  return (
    <div className={styles.home}>
      {its.problem && <p className={styles.wrong} role="alert">{its.problem}</p>}
      {part("disks", "장치 및 드라이브", disks)}
      {part("folders", "저장소", folders)}
      {part("clouds", "클라우드", clouds)}
      {!disks.length && !folders.length && !clouds.length && <p className={styles.none}>비어 있음</p>}
    </div>
  );
}

function Room({ pc, of }: { pc: string; of: Its }) {
  const { go, acts, menus } = useExplorer(), { total, free, used, cloud, no, stores } = of;
  const share = total && free !== null ? 1 - free / total : undefined, full = share !== undefined && share >= FULL;
  const roles = [...new Map(stores.map((one) => [`${one.role} ${one.shared}`, one])).values()];
  return (
    <button type="button" className={styles.room} data-full={full || undefined} {...acts.mark(pc, of.path, true)} {...buttonState(no, "unavailable")} onClick={() => go({ kind: "folder", pc, path: of.path })} onContextMenu={(e) => menus.place(e, { kind: "folder", pc, path: of.path }, { name: of.title, cloud, no: no || undefined })}>
      <i>{cloud ? <StoreMark cloud={cloud} size={44} /> : <BigDisk full={full} />}</i>
      <span>
        <span className={styles.called}><b data-keep title={of.title}>{of.title}</b>{roles.map((one) => <StoreRole key={`${one.role} ${one.shared}`} copy={one.role === "permanent"} shared={one.shared} />)}{full && <em>용량 부족</em>}</span>
        <Bar share={share} />
        {share !== undefined ? <small>{`남은 용량 ${bytes(free!)} / 전체 ${bytes(total!)}`}</small> : <small>{used !== null ? `사용 중 ${bytes(used)}` : no || "용량 확인 불가"}</small>}
        {of.below && <small data-keep={of.below !== "계정 모름" || undefined}>{of.below}</small>}
      </span>
    </button>
  );
}

// share: how much is used. Without it nobody tells how much there is in all.
export const Bar = ({ share }: { share?: number }) => <span className={styles.bar} data-full={(share !== undefined && share >= FULL) || undefined} data-open={share === undefined || undefined}>{share !== undefined && <i style={{ width: `${Math.min(100, Math.max(1, share * 100))}%` }} />}</span>;

const BigDisk = ({ full }: { full: boolean }) => (
  <svg width="52" height="38" viewBox="0 0 50 36" aria-hidden="true">
    <path d="M9.500 4h31L48 21H2z" fill="color-mix(in srgb, var(--accent) 45%, var(--solid))" /><rect x="2" y="19" width="46" height="14" rx="3.500" fill="var(--accent)" />
    <circle cx="41" cy="26" r="2.200" fill={full ? "#ff8b80" : "#8ff0c0"} /><path d="M8 26h14" stroke="var(--on-accent)" strokeOpacity="0.55" strokeWidth="2.200" strokeLinecap="round" />
  </svg>
);
