import { useState } from "react";

// Which boxes are folded, as they were left the last time in this browser. One that nobody has touched starts as it is told.
const KEY = "backup-folds", MOST = 400;
const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; } };

export function useFold(id: string, first: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => read()[id] ?? first);
  return [open, (next) => {
    setOpen(next);
    const all = read();
    delete all[id]; // the latest ones come last, and the oldest go
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(all), [id, next] as const].slice(-MOST)))); } catch { /* until the page closes */ }
  }];
}
