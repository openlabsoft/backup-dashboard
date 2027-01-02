import type { ExploreEntry, ExplorePage } from "@/lib/explore-types";
import { Tiny } from "../Egg";
import { bytes, time } from "../format";
import { Sign } from "../Icon";
import { OWN } from "../me";
import StoreRole from "../StoreRole";
import styles from "./Explorer.module.css";
import { cloudOf, ownerOf, signed } from "./clouds";
import Picture, { StoreMark } from "./Picture";
import { Folder, Glyph, Zipped } from "./signs";
import { useExplorer } from "./state";
import { cloudWord, countWord, insideWord, kindWord, sizeWord, sumOf } from "./words";

// At the right: what is known of what is chosen, or of the folder that is open.
export default function Details() {
  const { pane, pcName, edit } = useExplorer(), { page, chosen } = pane, one = chosen.length === 1 ? chosen[0] : undefined;
  if (!page) return <aside className={styles.details} aria-label="세부 정보" />;
  const { store, zip } = page, cloud = cloudOf(page), root = zip?.path === page.path ? zip : undefined, rows = one ? rowsOf(one) : chosen.length ? ([["선택", countWord(chosen)], ["용량 합계", sumOf(chosen) ? bytes(sumOf(chosen)) : ""]] as Rows) : root ? zipRows(root) : ([["종류", "폴더"], ["안에 있는 것", page.next ? `${page.total}개` : page.entries.length ? countWord(page.entries) : "비어 있음"]] as Rows);
  const reasons = one ? page.zip ? [one.no?.copy ?? ""] : [...new Set(Object.values((edit ? one.free : undefined) ?? one.no ?? {}))] : [];
  return (
    <aside className={styles.details} aria-label="세부 정보">
      <div className={styles.picture} data-egg={!!one?.file || undefined} data-many={chosen.length > 1 || undefined}>
        {one ? <Picture of={one} size={92} /> : chosen.length ? chosen.slice(0, 3).map((its) => (its.file ? <Tiny key={its.path} of={its.file.shape} /> : <Picture key={its.path} of={its} size={58} />)) : root ? <Zipped size={92} /> : <Folder size={92} />}
      </div>
      <h2 data-keep={chosen.length < 2 || undefined}>{one ? one.name : chosen.length ? `${chosen.length}개 선택` : page.name}</h2>
      {one?.file && <p className={styles.card}><Sign of="cards" /><span data-keep>{one.file.card.name}</span></p>}
      <dl>{rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {reasons.length > 0 && <p className={styles.reason}>{reasons[0]}</p>}
      <h3>위치</h3>
      <p className={styles.lies}>{store || cloud ? <StoreMark cloud={cloud} size={16} /> : pane.pc === OWN ? <Glyph of="browser" size={18} /> : <Sign of="pc" />}<span><b data-keep={!cloud || undefined}>{cloud ? cloudWord(cloud) : store ? store.name : pcName(pane.pc)}</b>{store && <StoreRole copy={store.role === "permanent"} shared={store.shared} />}{cloud && <small data-keep={cloud.account || !signed(cloud) ? true : undefined}>{ownerOf(cloud, page.way[0]?.name)}</small>}{(store || cloud) && <small data-keep>{pcName(pane.pc)}</small>}</span></p>
    </aside>
  );
}
type Rows = [name: string, value: string][];
const zipRows = ({ files, folders, bytes: size, left }: NonNullable<ExplorePage["zip"]>): Rows => [["종류", "zip 파일"], ["안에 있는 것", `폴더 ${folders}개, 파일 ${files}개`], ["압축 푼 용량", bytes(size)], ["위험한 이름이라 제외", left ? `${left}개` : ""]];
const rowsOf = (one: ExploreEntry): Rows => [
  ["종류", kindWord(one)], ["안에 있는 것", insideWord(one.inside)], [one.file ? "백업한 날짜" : "바뀐 날짜", one.file?.at ?? one.at ? time((one.file?.at ?? one.at)!) : ""],
  ["메모", one.file?.note ?? ""], ["잠금", one.file?.lock ? "잠김" : ""],
  ["용량", sizeWord(one.bytes)], ["나눈 파일", one.file?.parts ? `${one.file.parts}개` : ""], ["복원 테스트", one.file?.drill ? { ok: "성공", failed: "실패", skipped: "건너뜀" }[one.file.drill] : ""], ["사용하는 카드", one.cards?.map((card) => card.name).join(", ") ?? ""],
].filter((row): row is [string, string] => !!row[1]);
