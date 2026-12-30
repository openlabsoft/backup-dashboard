import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { IncomingMessage } from "node:http";
import { type Server, WebSocket } from "ws";
import { everything, look, number, reset } from "../lib/board";
import { depotViews } from "../lib/depots";
import { deleting } from "../lib/disks";
import { updateBlock } from "../lib/version";
import { shipments } from "../lib/ship";
import { list } from "../lib/engine";
import { member, waiting } from "../lib/login";
import { type Part, PARTS, type Whole } from "../lib/news";
import { notifyView } from "../lib/notify";
import { report, wanted, watch } from "../lib/pcs";
import { read, shared, trashView } from "../lib/store";
import type { Level, UpdateView } from "../lib/types";
import { attend } from "./pretend-mcp";

const SOON = 50; // ms: changes that come together are sent together
const LATEST = 1000; // ms: with thousands of PCs they are gathered for longer, but never for more than this
const SHARE = 10; // the look at what is new takes one part in ten of the time at most
const LOOK = 5000; // ms: for what changes by itself, such as a full disk or a folder that is gone
const FULL = 64 * 1024 * 1024; // bytes on their way to a page: one that is so far behind gets everything again once it has taken them

// parts: it takes only what has changed; at: the number of the last thing it got, 0 when it needs everything; error: the last problem it was told
type From = { req: IncomingMessage; level?: Level; parts: boolean; at: number; error?: string };

// Tells every open page how all backups stand: everything when it opens, and after that what has changed, at once. See news.ts.
@WebSocketGateway({ path: "/api/live" })
export class LiveGateway implements OnGatewayConnection, OnApplicationBootstrap, OnModuleDestroy {
  @WebSocketServer() private readonly server!: Server;
  private readonly from = new WeakMap<WebSocket, From>();
  private soon?: NodeJS.Timeout;
  private look?: NodeJS.Timeout;
  private turn: Promise<void> = Promise.resolve(); // one after the other, so that the numbers count along
  private next = 0; // not before this

  onApplicationBootstrap() {
    shared.changed = () => { this.soon ??= setTimeout(() => this.send(), Math.max(SOON, this.next - Date.now())); };
    this.look = setInterval(() => this.send(), LOOK);
  }

  onModuleDestroy() {
    shared.changed = undefined;
    clearTimeout(this.soon);
    clearInterval(this.look);
  }

  handleConnection(page: WebSocket, req: IncomingMessage) {
    // A browser lets any website connect, and says which one it is.
    if (!member(req)) return page.close(1008);
    const from: From = { req, level: member(req)?.level, parts: new URL(req.url ?? "", "http://x").searchParams.get("parts") === String(PARTS), at: 0 };
    this.from.set(page, from);
    page.on("error", console.error);
    page.on("close", () => watch(this.server.clients.size > 0));
    page.on("message", (data: Buffer) => {
      if (!from.parts || data.length > 100 || !from.at || String(data) !== "{\"whole\":true}") return;
      from.at = 0;
      shared.changed?.();
    });
    attend(page, () => { const who = member(req); return who?.level === "admin" ? who.id : undefined; });
    watch(true);
    this.send();
  }

  private async now() {
    const data = await read();
    const { acts = [], trash, notify, pcs, bosses, reserve } = data;
    // As it is now: some of it goes on changing while a backup runs.
    const jobs = await list(data);
    const own = JSON.parse(JSON.stringify({ jobs, trash: trashView(trash), depots: depotViews(data) }));
    // Running backups, drills and copies already travel with the cards. Add only the missing reasons.
    const removing = jobs.filter((j) => shared.active.has(j.id) && !shared.runs.has(j.id) && (!j.copying || j.copying.ended)).map((j) => j.id);
    if (!removing.length && deleting()) removing.push("");
    const stopped = Object.keys(data.state).filter((id) => data.state[id].stoppedService && !shared.runs.get(id)?.begun);
    const update: UpdateView = {
      reserve: reserve ?? null, going: !!shared.versioning, by: shared.versioning?.by,
      blocked: updateBlock(), removing: removing.length ? removing : undefined, stopped: stopped.length ? stopped : undefined,
    };
    return { own, pcs, bosses, acts, ships: shipments(), notify: notifyView(notify), waiting: waiting(), update };
  }
  // Only the administrator sees where notices go and who wants to join.
  private text(what: Whole | Part, all: boolean) {
    return JSON.stringify(what, (key, value) => (!all && (key === "notify" || key === "waiting") ? undefined : value));
  }

  private send() {
    clearTimeout(this.soon);
    this.soon = undefined;
    this.turn = this.turn.then(() => this.tell()).catch((e) => console.error("pages not told", e));
  }
  private async tell() {
    const far = wanted();
    if (!this.server.clients.size && !far) return; // nobody looks: a backup at night says this every second
    const began = Date.now();
    const pages: [WebSocket, From][] = [];
    for (const page of this.server.clients) {
      const from = this.from.get(page);
      if (!from) continue;
      // Signed out or taken out meanwhile, or the dashboard was closed to other devices. Someone who may do more or less now starts anew as well.
      if (member(from.req)?.level !== from.level) page.close(1008);
      else if (page.readyState === WebSocket.OPEN) pages.push([page, from]);
    }
    let part: Part | null, cards: number;
    try {
      const now = await this.now();
      if (far) await report({ ...now.own }).catch((e) => console.error("not told to the other PC", e));
      if (!pages.length) return;
      ({ part, cards } = look(now, pages.some(([, { error }]) => error !== undefined)));
    } catch (e) {
      reset();
      const error = (e as Error).message;
      for (const [page, from] of pages) if (from.error !== error) page.send(JSON.stringify({ error: from.error = error }));
      return;
    }
    // Each text is made once, however many pages are open.
    const made = new Map<string, string>();
    const once = (all: boolean, whole: boolean) => {
      const key = `${all} ${whole}`;
      if (!made.has(key)) made.set(key, this.text(whole ? everything() : part!, all));
      return made.get(key)!;
    };
    for (const [page, from] of pages) {
      const is = number(), waits = page.bufferedAmount;
      if (from.at === is || page.readyState !== WebSocket.OPEN) continue;
      if (waits > FULL || (from.at < 0 && waits)) { from.at = -1; continue; }
      page.send(once(from.level === "admin", !(from.parts && part && from.at > 0 && from.at === is - 1)));
      from.at = is;
      from.error = undefined;
    }
    this.next = Date.now() + Math.min(LATEST, Math.max((Date.now() - began) * SHARE, cards));
  }
}
