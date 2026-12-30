import { useSyncExternalStore } from "react";

// Which parts a card shows, chosen on the card itself and remembered by this browser.
export type Show = { steps: boolean; folders: boolean; log: boolean; detail: boolean };
const KEY = "backup-show";
const USUAL: Show = { steps: true, folders: true, log: true, detail: false };

let all: Record<string, Show> = {};
try { all = Object.fromEntries(Object.entries<Partial<Show>>(JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}).map(([id, show]) => [id, { ...USUAL, ...show }])); } catch { /* as usual then */ }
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
