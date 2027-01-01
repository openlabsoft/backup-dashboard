import type { JobType } from "./types";

// The backup of the dashboard itself, see self-backup.ts: what the page gets.

// A password or connection that is not in the file, or not on this PC any more. of: whose it is; id: of the card, the store or the way of notices; place: which place of a card.
export type Lack = { of: "card" | "store" | "notify"; id: string; place?: string; name: string; what: string };
// One thing that was looked at on this PC. bad: the card cannot be switched on; note: worth knowing.
export type Seen = { what: string; at?: string; state: "ok" | "note" | "bad"; text: string };
export type CardCheck = { id: string; name: string; type: JobType; good: boolean; seen: Seen[] };

export type Origin = { id: string; name: string };
export type OpenedView = { token: string; made: string; version: number | null; from: Origin; here: Origin; own: boolean; locked: boolean }; // own: made by this very dashboard
export type PreviewCard = CardCheck & { change: "new" | "change" | "same" };
export type PreviewView = { unlocked: boolean; cards: PreviewCard[]; only: string[]; stores: { name: string; change: PreviewCard["change"] }[]; settings: string[]; notify: string[]; lacks: Lack[]; runs: number }; // only: cards that are on this PC alone, and stay; settings: what is set differently; notify: ways of notices in it; runs: how many finished backups are written down in it
export type SelfView = {
  here: Origin; cards: number; stores: number; secrets: number;
  keep: { on: boolean; dir: string; at?: string; name?: string; fault?: string; many: number; most: number; same: boolean }; // at, name: the last one; many: how many are kept; same: that folder is on the disk of the dashboard
  before: { name: string; at: string }[]; // what was set before something was restored, the newest first
  restored?: { at: string; made: string; from: Origin; other: boolean; lacks: Lack[]; waiting: { id: string; name: string; type: JobType }[] }; // other: it came from another dashboard; waiting: cards that nobody looked at yet
};
