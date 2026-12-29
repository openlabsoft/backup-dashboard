// The most that can be entered, for the page, the check when it is saved, and MCP. The first three can be changed in the settings of the dashboard: see store.ts and, for the page, me.ts.
const CHANGED = { keep: 100, skip: 50, places: 10 };
export type Limits = typeof CHANGED;
export const HIGHEST: Limits = { keep: 10000, skip: 10000, places: 1000 }; // what they can be set to
export const MOST = { ...CHANGED, days: 365, retryMinutes: 10080, goneDays: 3650, splitGb: 5000, port: 65535 };
export const setLimits = (limits?: Partial<Limits>) => void Object.assign(MOST, CHANGED, limits);
export const limitsNow = (): Limits => ({ keep: MOST.keep, skip: MOST.skip, places: MOST.places });

// What a new backup is offered with.
export const START = { keep: 3, days: 5, weekdays: [3, 6], time: "21:30", retryMinutes: 30, goneDays: 30, splitGb: 10 };
