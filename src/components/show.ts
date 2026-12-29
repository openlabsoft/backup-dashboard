import { useSyncExternalStore } from "react";

// What a card shows of its steps, chosen on the card itself and remembered by this browser.
export type Show = { steps: boolean; detail: boolean };
const KEY = "backup-show";
const USUAL: Show = { steps: true, detail: false };

let all: Record<string, Show> = {};
try { all = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* as usual then */ }
const listeners = new Set<() => void>();
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

export function useShow(id: string): [Show, (change: Partial<Show>) => void] {
  const show = useSyncExternalStore(subscribe, () => all[id] ?? USUAL);
  return [show, (change) => {
    all = { ...all, [id]: { ...show, ...change } };
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* until the page closes */ }
    listeners.forEach((tell) => tell());
  }];
}
