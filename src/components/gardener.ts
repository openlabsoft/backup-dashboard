import { lazy, useSyncExternalStore } from "react";

// Whether Tori the acorn fairy looks after the page. Kept in this browser only, and off at first: then none of its code is fetched.
const KEY = "tori";
export const HIDDEN = "tori-hidden"; // sent away for now: a small one in the corner calls it back
let on = false;
try { on = localStorage.getItem(KEY) === "on"; } catch { /* off */ }
const listeners = new Set<() => void>();
const tell = (next: boolean) => { on = next; listeners.forEach((l) => l()); };
const changed = (e: StorageEvent) => { if (e.key === KEY) tell(e.newValue === "on"); }; // in another tab

const subscribe = (l: () => void) => {
  if (!listeners.size) addEventListener("storage", changed);
  listeners.add(l);
  return () => { listeners.delete(l); if (!listeners.size) removeEventListener("storage", changed); };
};
export const useGardener = () => useSyncExternalStore(subscribe, () => on);
// Just switched on here: it comes at once and big, also when it was sent away before.
let hired = -Infinity;
export const isNew = () => performance.now() - hired < 10_000;
export function employ(next: boolean) {
  hired = next ? performance.now() : -Infinity;
  try { localStorage.setItem(KEY, next ? "on" : "off"); if (next) localStorage.removeItem(HIDDEN); } catch { /* lasts until the page closes */ }
  tell(next);
}

export const Tori = lazy(() => import("./Tori"));
export const Garden = lazy(() => import("./Garden"));
export const Portrait = lazy(() => import("./ToriBody"));
