import type { Entry, Piece, Place } from "@/lib/logs";
import { FIXED } from "@/lib/fixed";
import { ask } from "./ask";
import { at } from "./me";

export type { Entry, Place };
export type Seen = { entries: Entry[]; busy: boolean; top: boolean; live: boolean; size: number; error: string }; // size: of the whole log; top: the very first is there; live: the very last is
const HOLD = 20_000; // entries in the page. What is farther away is let go and read again when somebody goes there
const NEAR = 500; // entries before those that are looked at, always kept
const AGAIN = 30_000; // ms after something went wrong

// The part of the log around what is looked at. Grows at both ends, as far as there is something.
export class Lines {
  private seen: Seen = { entries: [], busy: true, top: false, live: false, size: 0, error: "" };
  private up: Place | null = null;
  private down: Place | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private over = true;
  private reading = false;
  private begun = false;
  private first = 0; // the first entry that is looked at
  looksAt(n: number) { this.first = n; }
  private heard = () => {};
  private pc: string;
  private wanted: { errors: boolean; find: string };
  private from: Place | null;
  constructor(pc: string, wanted: { errors: boolean; find: string }, from: Place | null) { this.pc = pc; this.wanted = wanted; this.from = from; }

  now = () => this.seen;
  listen = (heard: () => void) => {
    this.heard = heard;
    this.over = false;
    if (this.begun) this.later();
    else void this.begin();
    return () => { this.over = true; this.heard = () => {}; clearTimeout(this.timer); };
  };
  private set(next: Partial<Seen>) { this.seen = { ...this.seen, ...next }; this.heard(); }

  private async read(way: "up" | "down", place: Place | null): Promise<Piece | null> {
    this.reading = true;
    const { errors, find } = this.wanted;
    const what = new URLSearchParams({ way, ...(place && { file: place.file, at: String(place.at) }), ...(errors && { errors: "yes" }), ...(find && { find }) });
    try {
      const piece = await ask<Piece>(at(this.pc, `/api/logs/lines?${what}`));
      return piece;
    } catch (e) {
      this.set({ busy: false, error: (e as Error).message });
      return null;
    } finally {
      this.reading = false;
    }
  }

  private async begin() {
    const piece = await this.read(this.from ? "down" : "up", this.from);
    if (!piece) return this.later(AGAIN);
    this.begun = true;
    this.up = piece.up;
    this.down = piece.down;
    this.set({ entries: piece.entries, busy: false, top: !piece.up, live: piece.end, size: piece.size, error: "" });
    this.later();
  }

  // Older ones. Called again and again while the first ones are near.
  async older() {
    if (this.reading || !this.begun || !this.up) return;
    this.set({ busy: true });
    const piece = await this.read("up", this.up);
    if (!piece) return;
    this.up = piece.up;
    const all = [...piece.entries, ...this.seen.entries], kept = all.slice(0, Math.max(HOLD, piece.entries.length)), gone = all[kept.length];
    if (gone) this.down = { file: gone.file, at: gone.at };
    this.set({ entries: kept, size: piece.size, busy: false, top: !piece.up, live: this.seen.live && !gone, error: "" });
  }

  // Newer ones: while the last ones are near, and from the end on whenever something was written.
  async newer() {
    if (this.reading || !this.begun) return;
    if (!this.down) { this.begun = false; return this.begin(); } // there was no log at all
    if (!this.seen.live) this.set({ busy: true });
    const piece = await this.read("down", this.down);
    if (!piece) return;
    this.down = piece.down;
    if (this.seen.live && piece.end && !piece.entries.length && !this.seen.error && !this.seen.busy) return;
    const all = [...this.seen.entries, ...piece.entries], cut = Math.max(0, Math.min(all.length - HOLD, this.first - NEAR)); // never what is looked at
    if (cut) this.up = { file: all[cut].file, at: all[cut].at };
    this.set({ entries: all.slice(cut), size: piece.size, busy: false, top: this.seen.top && !cut, live: piece.end, error: "" });
  }

  private later(wait: number = FIXED.logLook) {
    clearTimeout(this.timer);
    if (this.over) return;
    this.timer = setTimeout(async () => {
      if (!this.begun) return void this.begin();
      if (!document.hidden && (this.seen.live || this.seen.error)) await this.newer();
      this.later(this.seen.error ? AGAIN : undefined);
    }, wait);
  }
}
