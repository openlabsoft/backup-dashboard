import type { ExploreDo } from "@/lib/explore-types";
import { buttonState, explain } from "../explain";
import { Sign } from "../Icon";
import { Find } from "./Address";
import Drop, { type Choice } from "./Drop";
import styles from "./Explorer.module.css";
import { Dot, Glyph } from "./signs";
import { GROUPS, SORTS, useExplorer, VIEWS, viewWord } from "./state";

// What can be done here, the order of the lines and how they are shown.
export default function Tools() {
  const x = useExplorer(), { acts, menus, pane, order, view } = x, { page, spot } = pane;
  const no = spot.kind !== "folder" ? "폴더를 연 뒤 사용 가능" : !page ? "여는 중" : "";
  const state = (what: ExploreDo | "paste") => { const why = no || acts.why(what); return { ...buttonState(why, "unavailable"), "data-off": why ? true : undefined }; };
  const unless = (why: string | undefined, act: () => void) => (at: HTMLButtonElement) => (why ? explain(at.closest("div")!.parentElement!, why) : act());
  const make: Choice[] = [{ id: "folder", text: "새 폴더", sign: <Glyph of="newf" />, act: unless(no || page?.make, menus.newFolder) }];
  const sorts: Choice[] = [
    ...SORTS.map(([id, text]) => ({ id, text, on: order.sort === id, act: () => x.setOrder({ ...order, sort: id }) })),
    { id: "up", text: "오름차순", on: !order.down, line: true, act: () => x.setOrder({ ...order, down: false }) },
    { id: "down", text: "내림차순", on: order.down, act: () => x.setOrder({ ...order, down: true }) },
  ];
  const all = page?.entries.map((one) => one.path) ?? [];
  const more: Choice[] = [
    { id: "all", text: "모두 선택", sign: <Sign of="check" />, act: unless(no, () => pane.choose(all)) },
    { id: "none", text: "선택 해제", sign: <Sign of="close" />, act: unless(no, () => pane.choose([])) },
    ...GROUPS.map(([id, text], i) => ({ id: `group ${id}`, text: <>분류: {text}</>, on: x.group === id, line: !i, act: () => x.setGroup(id) })),
    { id: "compare", text: "백업 비교", sign: <Sign of="swap" />, line: true, act: unless(no || menus.whyCompare(), menus.compare) },
    { id: "store", text: "저장소로 설정", sign: <Sign of="settings" />, act: unless(no || page?.into, menus.setStore) },
    { id: "about", text: "속성", sign: <Sign of="report" />, act: unless(no, menus.about) },
  ];
  const sign = VIEWS.find(([id]) => id === view)?.[2] ?? "list";
  return (
    <div className={styles.tools} role="toolbar" aria-label="탐색기 도구">
      {page?.zip && <button type="button" className={styles.out} {...buttonState(acts.whyOut(), "unavailable")} onClick={acts.takeOut}><Glyph of="out" /><span>{pane.chosen.length > 1 ? `꺼내기 (${pane.chosen.length})` : "꺼내기"}</span></button>}
      <div className={styles.set}><Drop label="새로 만들기" choices={make}><Sign of="add" /><span>새로 만들기</span></Drop></div>
      <div className={styles.set}>
        <button type="button" aria-label="잘라내기" title="잘라내기 (Ctrl+X)" {...state("move")} onClick={acts.cut}><Glyph of="cut" /><span>잘라내기</span></button>
        <button type="button" aria-label="복사" title="복사 (Ctrl+C)" {...state("copy")} onClick={acts.copy}><Sign of="copy" /><span>복사</span></button>
        <button type="button" aria-label="붙여넣기" title="붙여넣기 (Ctrl+V)" {...state("paste")} onClick={acts.paste}><Glyph of="paste" /><span>붙여넣기</span></button>
        <button type="button" aria-label="이름 바꾸기" title="이름 바꾸기 (F2)" {...state("rename")} onClick={acts.rename}><Glyph of="pen" /><span>이름 바꾸기</span></button>
        <button type="button" aria-label="삭제" title="삭제 (Delete)" data-bad {...state("delete")} onClick={acts.remove}><Sign of="remove" /><span>삭제</span></button>
      </div>
      <div className={styles.set}>
        <Drop label="정렬" choices={sorts}><Glyph of="sort" /><span>정렬</span></Drop>
        <Drop label="보기" choices={VIEWS.map(([id, text, , letter]) => ({ id, text, letter, on: view === id, mark: <Dot />, line: id === "eggs", act: () => x.setView(id) }))}>{sign === "egg" ? <Sign of="egg" /> : <Glyph of={sign} />}<span>{viewWord(view)}</span></Drop>
        <Drop choices={more} label="더 보기" arrow={false}><Glyph of="dots" /></Drop>
      </div>
      {view === "two" && <Find panes={x.panes} />}
      <span className={styles.gap} />
      {view === "two" && <button type="button" className={`${styles.side} ${styles.both}`} aria-pressed={x.trees} aria-label="양쪽 폴더 목록" title="양쪽 폴더 목록" onClick={() => x.setTrees(!x.trees)}><Glyph of="trees" /><span>양쪽 폴더 목록</span></button>}
      <button type="button" className={styles.side} aria-pressed={x.details} onClick={() => x.setDetails(!x.details)}><Glyph of="side" /><span>세부 정보</span></button>
    </div>
  );
}
