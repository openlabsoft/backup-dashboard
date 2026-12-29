import { forPc } from "./me";

// Puts a text on the clipboard. Over plain http from another device the browser has no clipboard of its own to offer, so the old way is tried too.
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const before = document.activeElement as HTMLElement | null;
    const box = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    box.style.cssText = "position: fixed; top: 0; opacity: 0";
    // While a popup is open nothing outside of it can be selected.
    ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body).append(box);
    box.select();
    const done = document.activeElement === box && document.execCommand("copy");
    box.remove();
    before?.focus();
    return done;
  }
}

// What to do with the address of a folder that was copied.
export const paste = (job: { pc?: string }) => forPc("주소 복사 완료. 탐색기 주소 칸에 붙여 넣기 가능", "주소 복사 완료. 파일 관리자의 주소 칸에 붙여 넣기 가능", job);
