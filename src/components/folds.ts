import { type RefObject, useEffect, useState } from "react";

// Which boxes are folded, as they were left the last time in this browser. One that nobody has touched starts as it is told. `must`: open whatever was left.
const KEY = "backup-folds", MOST = 1000, SHOW = "backup-unfold";
const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; } };

export function useFold(id: string, first: boolean, must = false): [boolean, (open: boolean, keep?: boolean) => void] {
  const [open, setOpen] = useState(() => must || (read()[id] ?? first));
  return [open, (next, keep = true) => {
    setOpen(next);
    if (!keep) return;
    const all = read();
    delete all[id]; // the latest ones come last, and the oldest go
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(all), [id, next] as const].slice(-MOST)))); } catch { /* until the page closes */ }
  }];
}

// The same for many boxes at once.
export function useFolds(): [(id: string) => boolean, (ids: string[], open: boolean) => void] {
  const [now, setNow] = useState(read);
  return [(id) => now[id] ?? true, (ids, open) => {
    const mine = Object.fromEntries(ids.map((id) => [id, open])), rest = Object.entries(read()).filter(([id]) => !(id in mine));
    setNow((all) => ({ ...all, ...mine }));
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...rest, ...Object.entries(mine)].slice(-MOST)))); } catch { /* until the page closes */ }
  }];
}

// Something in folded boxes has to be seen: all that are around it open. It is not remembered, for nobody asked for it.
export const unfold = (at: Element) => { at.dispatchEvent(new CustomEvent(SHOW, { bubbles: true })); };
export function useUnfold(box: RefObject<HTMLElement | null>, onShow: () => void) {
  useEffect(() => {
    const it = box.current!;
    it.addEventListener(SHOW, onShow);
    return () => it.removeEventListener(SHOW, onShow);
  });
}

// Whether a field is in use, though it may be in a box that is folded: see Part.tsx.
const ofPart = (at: HTMLElement) => at.parentElement?.hasAttribute("data-shut") || (at.parentElement?.hasAttribute("data-open") && at.parentElement.parentElement?.hasAttribute("data-shut"));
export function inUse(field: HTMLElement) {
  for (let at: HTMLElement | null = field; at && at.tagName !== "FORM"; at = at.parentElement) if ((at.hidden || at.inert || at.hasAttribute("data-guard")) && !ofPart(at)) return false;
  return true;
}
