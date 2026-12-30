// The most that can be entered, for the page, the check when it is saved, and MCP. The first five can be changed in the settings of the dashboard: see store.ts and, for the page, me.ts.
// hours: how long a backup may take, from its first step to its last. After that something is wrong: it is stopped and has failed.
// again: how many more times the repository is asked for a new version when it refuses the login.
const CHANGED = { keep: 100, skip: 50, places: 10, hours: 24, again: 2 };
export type Limits = typeof CHANGED;
export const HIGHEST: Limits = { keep: 10000, skip: 10000, places: 1000, hours: 8760, again: 10 }; // what they can be set to
export const LOWEST: Limits = { keep: 1, skip: 1, places: 1, hours: 1, again: 0 };
export const MOST = { ...CHANGED, days: 365, drillDays: 365, retryMinutes: 10080, goneDays: 3650, splitGb: 5000, port: 65535 };
export const setLimits = (limits?: Partial<Limits>) => void Object.assign(MOST, CHANGED, limits);
export const limitsNow = (): Limits => ({ keep: MOST.keep, skip: MOST.skip, places: MOST.places, hours: MOST.hours, again: MOST.again });

// What a new backup is offered with.
export const START = { keep: 3, days: 5, weekdays: [3, 6], time: "21:30", retryMinutes: 30, goneDays: 30, splitGb: 10, drillDays: 7 };

export function drillTime(time?: string) {
  const [hour, minute] = (time || START.time).split(":");
  return String((Number(hour) + 2) % 24).padStart(2, "0") + ":" + minute;
}
