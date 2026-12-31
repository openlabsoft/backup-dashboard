
import { tr } from "@/i18n";

// What is said once a path was copied, split where the name of its PC goes. The name itself is not translated.
export const aroundPc = () => tr("{0}에 있는 경로가 복사되었어요").split("{0}");
export const pathCopied = (pc: string) => aroundPc().join(pc === "이 PC" ? tr(pc) : pc);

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
