import { createContext, type MouseEvent, type ReactNode, type RefObject, useContext } from "react";
import { createPortal } from "react-dom";
import Bubble from "./Bubble";
import type { Way } from "./Carry";
import Menu, { type Item } from "./explorer/Menu";
import { Sign } from "./Icon";

// The menu of the right button on an egg. It has what the buttons in its bubble do, see EggDetails, and stands there instead of the bubble.
export type MenuAt = { at: { left: number; right: number; top: number; bottom: number }; on: HTMLElement }; // on: the egg
export const AsMenu = createContext<(MenuAt & { onClose: () => void }) | null>(null);
// Several that were chosen, if this one is among them. An egg is told by its data-lies. no: why none of them can go.
export type Several = (id: string) => { count: number; no: (way: Way) => string; carry: (way: Way) => void } | undefined;
export const Together = createContext<Several | undefined>(undefined);

// The key for the menu tells no place: then it stands below the egg. While a finger drags one, no menu opens.
export const opensMenu = (open: (menu: MenuAt) => void) => (e: MouseEvent<Element>) => {
  if (e.defaultPrevented) return;
  e.preventDefault();
  const egg = e.currentTarget.getBoundingClientRect(), none = !e.clientX && !e.clientY, x = none ? egg.left + egg.width / 2 : e.clientX, y = none ? egg.bottom : e.clientY;
  open({ at: { left: x, right: x, top: y, bottom: y }, on: e.currentTarget as HTMLElement });
};
export const over = (on: HTMLElement, menu: ReactNode) => createPortal(menu, on.closest("dialog") ?? document.body);

// What one file alone can do is told for several too.
const ONE = "한 개씩만 가능";
function Many({ at, on, onClose, its: { count, no, carry } }: MenuAt & { onClose: () => void; its: NonNullable<ReturnType<Several>> }) {
  const go = (way: Way, text: string): Item => ({ id: way, text, sign: <Sign of={way === "move" ? "open" : "copy"} />, no: no(way), act: () => carry(way) });
  return over(on, <Menu at={at} label="파일 메뉴" onClose={onClose} items={[
    go("move", `${count}개 영구 저장소로 이동`), go("copy", `${count}개 영구 저장소에 복사`), "line",
    { id: "see", text: "파일 탐색기에서 보기", sign: <Sign of="folder" />, no: ONE }, { id: "list", text: "파일 목록 보기", sign: <Sign of="lines" />, no: ONE }, { id: "address", text: "경로 복사", sign: <Sign of="link" />, no: ONE }, { id: "test", text: "복원 테스트", sign: <Sign of="restore" />, no: ONE }, { id: "fetch", text: "내려받기", sign: <Sign of="down" />, no: ONE }, "line",
    { id: "note", text: "메모", sign: <Sign of="note" />, no: ONE }, { id: "lock", text: "잠그기", sign: <Sign of="lock" />, no: ONE }, "line",
    { id: "drop", text: "백업 파일 삭제", sign: <Sign of="remove" />, bad: true, no: ONE },
  ]} />);
}

// children: the details of the egg that was pressed, which are the bubble or, with `menu`, the menu.
export default function EggBubble({ frame, menu, onClose, children }: { frame: RefObject<HTMLElement | null>; menu?: MenuAt; onClose: () => void; children: ReactNode }) {
  const several = useContext(Together);
  if (!menu) return <Bubble followSize frame={frame} onClose={onClose}>{children}</Bubble>;
  const id = menu.on.closest<HTMLElement>("[data-lies]")?.dataset.lies, its = id === undefined ? undefined : several?.(id), key = `${menu.at.left} ${menu.at.top}`;
  return its ? <Many key={key} {...menu} its={its} onClose={onClose} /> : <AsMenu key={key} value={{ ...menu, onClose }}>{children}</AsMenu>;
}
