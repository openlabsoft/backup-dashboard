import { useMemo, useState } from "react";
import type { ExploreFound } from "@/lib/explore-types";
import type { Egg, Spot } from "@/lib/file-eggs";
import { PAGE } from "@/lib/pages";
import { placesOf } from "@/lib/places";
import { cloudName } from "@/lib/steps";
import type { DepotView, Drive } from "@/lib/types";
import { spotAccount, tellsAccount, UNKNOWN, useAccounts } from "../accounts";
import { ask } from "../ask";
import { Tiny } from "../Egg";
import { explain } from "../explain";
import { atOf, readList, type Side, useFiles, useLoaded } from "../files-of";
import { bytes, time } from "../format";
import Icon, { Sign } from "../Icon";
import { nameOf } from "../kinds";
import Mark from "../Mark";
import StoreRole from "../StoreRole";
import ColumnEdge, { ownCols } from "./Columns";
import styles from "./Home.module.css";
import { lineOf, type Place, type Star, starId, turnStar, useOften, usePins, useStars } from "./kept";
import { fileLink, openExplorer } from "./link";
import { idOf } from "./pane";
import { PinButton } from "./Pins";
import Section from "./Section";
import { Folder, Glyph } from "./signs";
import { useExplorer } from "./state";

const TABS = [["recent", "최근 항목"], ["stars", "즐겨찾기"], ["shared", "공용 저장소"]] as const;
type Tab = (typeof TABS)[number][0];
const KEY = "explorer-home"; // which list was looked at last
const lastTab = (): Tab => { try { return TABS.find(([id]) => id === localStorage.getItem(KEY))?.[0] ?? "recent"; } catch { return "recent"; } };
const STEP = 30, LOOKS = 10; // lines that are added at a time; pages that are looked through for them at most
const EACH = "" as Side; // neither side only

type Depots = Record<string, DepotView[]>;
const depotOf = (egg: Egg, spot: Spot) => (spot.copy ? spot.file.depot : placesOf(egg.job).find((one) => one.id === spot.id)?.depot?.id);
const isShared = (egg: Egg, spot: Spot, depots: Depots) => { const id = depotOf(egg, spot); return !!id && !!depots[spot.pc]?.some((one) => one.id === id); };
function lineFor(egg: Egg, spot: Spot, depots: Depots): Star {
  const { job } = egg, { drive } = spot;
  return {
    pc: spot.pc, job: job.id, place: spot.id, name: spot.file.name, at: egg.at, bytes: spot.file.bytes, card: nameOf(job), type: job.type, shape: spot.form.shape,
    title: drive ? cloudName(drive as Drive) : spot.dir || spot.name, copy: spot.copy, shared: isShared(egg, spot, depots),
    drive: drive && { ...(drive.s3 && { s3: { kind: drive.s3.kind } }) }, account: spotAccount(job.id, spot),
  };
}

// The start page: favourites, recent backups, files with a star, the files in the stores for all.
export default function Home() {
  const pins = usePins(), often = useOften(), [tab, setTab] = useState(lastTab);
  const turn = (id: Tab) => { setTab(id); try { localStorage.setItem(KEY, id); } catch { /* until the page closes */ } };
  const tabs = (
    <div className={styles.tabs} role="tablist">
      {TABS.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => turn(id)}>{id === "recent" ? <Sign of="queue" /> : <Glyph of={id === "stars" ? "star" : "cloud"} size={16} />}{text}</button>)}
    </div>
  );
  return (
    <div className={styles.home}>
      <Section id="favourites" title="즐겨찾기" count={pins.length + often.length}>
        {pins.length + often.length > 0 ? <div className={styles.cards}>{pins.map((one) => <Favourite key={idOf(one.pc, one.path)} of={one} pinned />)}{often.map((one) => <Favourite key={idOf(one.pc, one.path)} of={one} />)}</div> : <p className={styles.nothing}>고정한 폴더 없음</p>}
      </Section>
      <Section id="files" title="파일" head={tabs}>{tab === "stars" ? <Stars /> : <Files key={tab} shared={tab === "shared"} />}</Section>
    </div>
  );
}

function Favourite({ of, pinned }: { of: Place; pinned?: boolean }) {
  const { go, acts, menus, pcName } = useExplorer(), at = lineOf(of, pcName);
  return (
    <div className={styles.favourite} {...acts.mark(of.pc, of.path, true)} onContextMenu={(e) => menus.place(e, { kind: "folder", pc: of.pc, path: of.path }, { name: of.name, cloud: of.cloud })}>
      <button type="button" onClick={() => go({ kind: "folder", pc: of.pc, path: of.path })}>
        <Folder size={46} />
        <span><b data-keep title={of.name}>{of.name}</b><small data-keep title={at}>{at}</small>{of.role && <StoreRole copy={of.role === "permanent"} shared={of.shared} />}</span>
      </button>
      <PinButton of={of} pinned={pinned} />
    </div>
  );
}

function Files({ shared }: { shared: boolean }) {
  const { pcs, jobs, depots } = useExplorer(), { head, loaded, wrong, lost } = useFiles(pcs, jobs), [want, setWant] = useState(STEP);
  const at = head ? atOf(head.rev, {}) : "", ids = JSON.stringify(Object.entries(depots).map(([pc, all]) => [pc, all.map((one) => one.id)])), any = !shared || Object.values(depots).some((all) => all.length > 0);
  const got = useLoaded(`${shared} ${want} ${at} ${ids}`, head && any ? () => (shared ? sharedOnes(at, want, depots) : recentOnes(at, want, depots)) : null, lost, head?.turn);
  if (!any) return <p className={styles.nothing}>공용 저장소 없음</p>;
  if (!got) return <p className={styles.nothing} role={wrong ? "alert" : undefined}>{wrong || "여는 중"}</p>;
  const { lines, more } = got.value;
  if (!lines.length) return <p className={styles.nothing}>{loaded ? "백업 파일 없음" : "여는 중"}</p>;
  return <><Lines of={lines} />{more && <button type="button" className={styles.more} onClick={() => setWant(want + STEP)}>더 보기</button>}</>;
}
type Got = { lines: Star[]; more: boolean };
// Every file by itself, the newest first.
async function recentOnes(at: string, want: number, depots: Depots): Promise<Got> {
  const { eggs, total } = await readList(at, EACH, false, 0, want);
  return { lines: eggs.map((egg) => lineFor(egg, egg.spots[0], depots)), more: total > eggs.length };
}
// Every file by itself. Which of them lie in such a store is seen only here: page after page until there are enough.
async function sharedOnes(at: string, want: number, depots: Depots): Promise<Got> {
  const lines: Star[] = [], most = LOOKS * (want / STEP);
  for (let i = 0; i < most; i++) {
    const { eggs, total } = await readList(at, EACH, true, i * PAGE, PAGE);
    for (const egg of eggs) if (isShared(egg, egg.spots[0], depots)) lines.push(lineFor(egg, egg.spots[0], depots));
    if ((i + 1) * PAGE >= total) return { lines: lines.slice(0, want), more: lines.length > want };
    if (lines.length >= want) break;
  }
  return { lines: lines.slice(0, want), more: true };
}

function Stars() {
  const stars = useStars(), sorted = useMemo(() => stars.toSorted((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1)), [stars]);
  return sorted.length ? <Lines of={sorted} /> : <p className={styles.nothing}>별표한 파일 없음</p>;
}

const COLUMNS = [["name", "이름"], ["card", "백업 카드"], ["where", "저장소"], ["at", "날짜"], ["bytes", "용량"]], IDS = COLUMNS.map(([id]) => id);
// Files wherever they lie. One that is opened shows in its folder.
function Lines({ of }: { of: Star[] }) {
  const { go, menus, pcName, cols } = useExplorer(), stars = useStars(), starred = new Set(stars.map(starId)), [picked, setPicked] = useState("");
  const mailAt = useAccounts(of.filter((one) => tellsAccount(one.drive)).map((one) => one.pc)), [busy, setBusy] = useState(false);
  async function open({ pc, job, place, name }: Star, line: HTMLElement) {
    if (busy) return;
    setBusy(true);
    try {
      const { path, entry } = await ask<ExploreFound>("/api/explore/find", "POST", { job, place, name }, pc);
      go({ kind: "folder", pc, path }, entry?.path);
    } catch (e) { explain(line, (e as Error).message); setBusy(false); }
  }
  function keys(e: React.KeyboardEvent<HTMLElement>, one: Star) {
    if (e.target !== e.currentTarget) return;
    const by = { ArrowDown: "nextElementSibling", ArrowUp: "previousElementSibling" }[e.key] as "nextElementSibling" | undefined;
    if (e.key === "Enter") void open(one, e.currentTarget);
    else if (by) { e.preventDefault(); (e.currentTarget[by] as HTMLElement | null)?.focus(); }
  }
  return (
    <div className={styles.lines} role="table" aria-busy={busy} data-columns {...ownCols(cols, "home", IDS)}>
      <div role="row" className={styles.titles}><span role="columnheader" aria-label="즐겨찾기" />{COLUMNS.map(([id, text]) => <span key={id} role="columnheader" data-col={id} aria-sort={id === "at" ? "descending" : undefined}><span>{text}</span>{id === "at" && <Sign of="down" />}<ColumnEdge of="home" id={id} ids={IDS} text={text} /></span>)}</div>
      <div role="rowgroup">
        {of.map((one) => {
          const id = starId(one), on = starred.has(id), mail = tellsAccount(one.drive) ? mailAt(one.pc, one.account) : "", text = on ? "즐겨찾기 해제" : "즐겨찾기에 추가";
          return (
            <div key={id} role="row" tabIndex={0} className={styles.line} aria-selected={picked === id} title={one.name} onFocus={() => setPicked(id)} onDoubleClick={(e) => { if (!(e.target as Element).closest("button")) void open(one, e.currentTarget); }} onKeyDown={(e) => keys(e, one)}
              onContextMenu={(e) => { const line = e.currentTarget; menus.show(e, [{ id: "open", text: "열기", sign: <Sign of="open" />, keys: "Enter", act: () => void open(one, line) }, { id: "window", text: "새 창으로 열기", sign: <Glyph of="browser" />, act: () => openExplorer(fileLink(one)) }, "line", { id: "star", text, sign: <Glyph of="star" />, act: () => turnStar(one) }], true); }}>
              <span role="cell"><button type="button" className={styles.star} aria-pressed={on} aria-label={text} title={text} onClick={() => turnStar(one)}><Glyph of="star" size={17} /></button></span>
              <span role="cell" className={styles.name}><Tiny of={one.shape} /><b data-keep>{one.name}</b></span>
              <span role="cell" className={styles.which} data-kind={one.type}><i><Icon type={one.type} /></i><span data-keep title={one.card}>{one.card}</span></span>
              <span role="cell" className={styles.where}><Mark drive={one.drive as Pick<Drive, "s3"> | undefined} size={17} /><span><b data-keep={!one.drive || undefined} title={one.title}>{one.title}</b><StoreRole copy={one.copy} shared={one.shared} /><small data-keep={mail !== UNKNOWN || undefined}>{mail || pcName(one.pc)}</small></span></span>
              <span role="cell" className={styles.when}>{one.at ? time(one.at) : ""}</span>
              <span role="cell" className={styles.size}>{typeof one.bytes === "number" ? bytes(one.bytes) : ""}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
