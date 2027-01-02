import { listMessages } from "../lib/list-parts";
import { relayWatching, relayState, relayPeer, relayProgress } from "../lib/relay";
import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { IncomingMessage } from "node:http";
import { type Server, WebSocket } from "ws";
import { everything, look, number, reset } from "../lib/board";
import { alarm, lookAt, nextLook } from "../lib/clock";
import { FIXED } from "../lib/fixed";
import { depotViews } from "../lib/depots";
import { deleting } from "../lib/disks";
import { drilling } from "../lib/drill";
import { updateBlock } from "../lib/version";
import { shipments, shipping } from "../lib/ship";
import { list } from "../lib/job-list";
import { member, staysUntil, waiting } from "../lib/login";
import { cut, type Part, PARTS, type Whole } from "../lib/news";
import { PAGE } from "../lib/pages";
import { noticeFailures, notifyView } from "../lib/notify";
import { eager, report, reportAt, wanted, wantsPhone } from "../lib/pc-link";
import { watch } from "../lib/pcs";
import { restoring } from "../lib/restore";
import { read, shared, trashView } from "../lib/store";
import type { Level, UpdateView } from "../lib/types";
import { CardPages } from "./card-pages";
import { attend } from "./virtual";

const SOON = 50; // ms: changes that come together are sent together
const LATEST = 1000; // ms: with thousands of PCs they are gathered for longer, but never for more than this
const SHARE = 10; // the look at what is new takes one part in ten of the time at most
const LOOK = 5000; // ms: while something runs, and after a problem
const LEAST = 1000; // ms between two looks at what changes by itself, such as a full disk or a folder that is gone: when that is, is told by lookAt()
const FULL = 64 * 1024 * 1024; // bytes on their way to a page: one that is so far behind gets everything again once it has taken them

// parts: it takes only what has changed; cuts: never more than PAGE cards in one message; at: the number of the last thing it got, 0 when it needs everything; error: the last problem it was told
type From = { cards?: CardPages; req: IncomingMessage; level?: Level; parts: boolean; cuts: boolean; at: number; error?: string };

// Tells every open page how all backups stand: everything when it opens, and after that what has changed, at once. See news.ts.
@WebSocketGateway({ path: "/api/live" })
export class LiveGateway implements OnGatewayConnection, OnApplicationBootstrap, OnModuleDestroy {
  @WebSocketServer() private readonly server!: Server;
  private readonly from = new WeakMap<WebSocket, From>();
  private soon?: NodeJS.Timeout;
  private readonly look = alarm(() => this.send());
  private turn: Promise<void> = Promise.resolve(); // one after the other, so that the numbers count along
  private next = 0; // not before this

  onApplicationBootstrap() {
    shared.changed = () => { this.soon ??= setTimeout(() => this.send(), Math.max(SOON, this.next - Date.now())); };
  }

  onModuleDestroy() {
    shared.changed = undefined;
    clearTimeout(this.soon);
    this.look();
  }

  handleConnection(page: WebSocket, req: IncomingMessage) {
    // A browser lets any website connect, and says which one it is.
    if (!member(req)) return page.close(1008);
    const from: From = { req, level: member(req)?.level, parts: new URL(req.url ?? "", "http://x").searchParams.get("parts") === String(PARTS), cuts: new URL(req.url ?? "", "http://x").searchParams.has("cuts"), at: 0 };
    if (from.parts && from.cuts && new URL(req.url ?? "", "http://x").searchParams.has("cards")) from.cards = new CardPages();
    this.from.set(page, from);
    page.on("error", console.error);
    page.on("close", () => watch(this.server.clients.size > 0));
    page.on("message", (data: Buffer) => {
      if (from.cards && data.length <= FULL && data.toString("utf8", 0, 9) === '{"cards":') {
        if (member(req)?.level !== from.level) return page.close(1008);
        from.cards.select(String(data), from.at > 0 ? everything : () => ({}), (text) => page.send(text));
        return;
      }
      if (!from.parts || data.length > 100 || !from.at || String(data) !== "{\"whole\":true}") return;
      from.at = 0;
      shared.changed?.();
    });
    // What is virtual goes to its administrator alone, beside everything else.
    const who = member(req), language = new URL(req.url ?? "", "http://x").searchParams.get("lang") ?? "ko";
    if (who?.level === "admin" && who.id && from.cuts) attend(page, who, language);
    watch(true);
    this.send();
  }

  private async now() {
    const data = await read();
    const { acts = [], trash, notify, pcs, bosses, reserve } = data;
    // As it is now: some of it goes on changing while a backup runs.
    const jobs = await list(data);
    if (relayWatching()) relayState(data);
    const own = JSON.parse(JSON.stringify({ jobs, trash: trashView(trash), depots: depotViews(data) }));
    // Running backups, drills and copies already travel with the cards. Add only the missing reasons.
    const removing = jobs.filter((j) => shared.active.has(j.id) && !shared.runs.has(j.id) && !restoring(j.id) && (!j.copying || j.copying.ended)).map((j) => j.id);
    if (!removing.length && deleting()) removing.push("");
    const stopped = Object.keys(data.state).filter((id) => data.state[id].stoppedService && !shared.runs.get(id)?.begun);
    const update: UpdateView = {
      reserve: reserve ?? null, going: !!shared.versioning, by: shared.versioning?.by,
      blocked: updateBlock(), removing: removing.length ? removing : undefined, stopped: stopped.length ? stopped : undefined,
    };
    if (wantsPhone()) own.phone = await relayPeer(data);
    return { own, pcs, bosses, acts, ships: shipments(), notify: notifyView(notify, data.relay), waiting: waiting(), update };
  }
  // Only the administrator sees where notices go and who wants to join.
  private text(what: Whole | Part, all: boolean, cuts: boolean, selection?: CardPages) {
    return (cuts ? cut(what, PAGE) : [what]).flatMap((one) => listMessages(selection ? selection.project(one) : one, (key) => !all && (key === "notify" || key === "waiting")));
  }

  private send() {
    clearTimeout(this.soon);
    this.soon = undefined;
    this.turn = this.turn.then(() => this.tell()).catch((e) => console.error("pages not told", e));
  }
  private async tell() {
    const far = wanted();
    relayProgress();
    if (!this.server.clients.size && !far) {
      if (relayWatching()) relayState(await read());
      return this.look(Math.min(reportAt(), relayWatching() ? Date.now() + FIXED.disk : Infinity));
    }
    this.look();
    nextLook();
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
      if (pages.length || eager() || relayWatching()) {
        if (shared.active.size || drilling() || deleting() || shipping()) lookAt(Date.now() + LOOK);
        for (const [, { req }] of pages) lookAt(staysUntil(req) + 1);
        this.look(Math.max(nextLook(), Date.now() + LEAST));
      }
      if (far) await report({ ...now.own, noticeFailures: noticeFailures() }).catch((e) => console.error("not told to the other PC", e));
      if (!pages.length) return;
      ({ part, cards } = look(now, pages.some(([, { error }]) => error !== undefined)));
    } catch (e) {
      reset();
      this.look(Date.now() + LOOK);
      const error = (e as Error).message;
      for (const [page, from] of pages) if (from.error !== error) page.send(JSON.stringify({ error: from.error = error }));
      return;
    }
    // Pages that take the same data share the same text.
    const made = new Map<string, string[]>();
    const once = (all: boolean, whole: boolean, cuts: boolean, selection?: CardPages) => {
      if (selection) return this.text(whole ? everything() : part!, all, cuts, selection);
      const key = `${all} ${whole} ${cuts}`;
      if (!made.has(key)) made.set(key, this.text(whole ? everything() : part!, all, cuts));
      return made.get(key)!;
    };
    for (const [page, from] of pages) {
      const is = number(), waits = page.bufferedAmount;
      if (from.at === is || page.readyState !== WebSocket.OPEN) continue;
      if (waits > FULL || (from.at < 0 && waits)) { from.at = -1; continue; }
      for (const text of once(from.level === "admin", !(from.parts && part && from.at > 0 && from.at === is - 1), from.cuts, from.cards)) page.send(text);
      from.at = is;
      from.error = undefined;
    }
    this.next = Date.now() + Math.min(LATEST, Math.max((Date.now() - began) * SHARE, cards));
  }
}
