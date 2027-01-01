import { type RefObject, useCallback, useEffect, useState } from "react";

// Which boxes are folded, as they were left the last time in this browser. One that nobody has touched starts as it is told. `must`: open whatever was left.
const KEY = "backup-folds", MOST = 1000, SHOW = "backup-unfold";
const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; } };

export { read as readFolds };

export function rememberFolds(ids: string[], open: boolean) {
  const all = read();
  for (const id of ids) {
    delete all[id]; // the latest ones come last, and the oldest go
    all[id] = open;
  }
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-MOST)))); } catch { /* until the page closes */ }
}

export function useFold(id: string, first: boolean, must = false): [boolean, (open: boolean, keep?: boolean) => void] {
  const [open, setOpen] = useState(() => must || (read()[id] ?? first));
  return [open, (next, keep = true) => {
    setOpen(next);
    if (keep) rememberFolds([id], next);
  }];
}

// A bulk choice also applies to future items. Only individual overrides need an ID.
type Choice = { open: boolean; exceptions: Set<string> };
type Scope = "cards" | "files" | "disks" | "stores";
function choice(key: string, scope: Scope): Choice {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof stored?.open === "boolean" && Array.isArray(stored.exceptions)) {
      return { open: stored.open, exceptions: new Set<string>(stored.exceptions) };
    }
    if (scope === "cards") return { open: localStorage.getItem("backup-brief") !== "yes", exceptions: new Set() };
    const prefix = scope === "stores" ? /^stores pc / : scope === "disks" ? /^disks pc / : /^(files |store )/;
    const old = Object.entries(read()).filter(([id, value]) => prefix.test(id) && !value);
    return { open: true, exceptions: new Set(old.map(([id]) => id)) };
  } catch { return { open: true, exceptions: new Set() }; }
}

export function useFolds(scope: Scope) {
  const key = "backup-folds-" + scope;
  const [state, setState] = useState(() => choice(key, scope));
  const isOpen = useCallback((id: string) => state.open !== state.exceptions.has(id), [state]);
  const save = useCallback((open: boolean, exceptions: Set<string>) => {
    setState({ open, exceptions });
    try { localStorage.setItem(key, JSON.stringify({ open, exceptions: [...exceptions] })); } catch { /* until the page closes */ }
  }, [key]);
  const setMany = useCallback((ids: string[], open: boolean) => {
    const next = new Set(state.exceptions);
    for (const id of ids) {
      if (open === state.open) next.delete(id);
      else next.add(id);
    }
    save(state.open, next);
  }, [save, state]);
  const setOne = useCallback((id: string, open: boolean) => setMany([id], open), [setMany]);
  return { defaultOpen: state.open, isOpen, exceptions: state.exceptions, setOne, setMany, setAll: (open: boolean, exceptions?: string[]) => save(open, new Set(exceptions)) };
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
