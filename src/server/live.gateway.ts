import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { IncomingMessage } from "node:http";
import { type Server, WebSocket } from "ws";
import { depotViews } from "../lib/depots";
import { list } from "../lib/engine";
import { member, waiting } from "../lib/login";
import { notifyView } from "../lib/notify";
import { pcsView, report, together, wanted, watch } from "../lib/pcs";
import { read, shared, trashView } from "../lib/store";
import type { Level } from "../lib/types";
import { attend } from "./pretend-mcp";

const SOON = 50; // ms: changes that come together are sent together
const LOOK = 5000; // ms: for what changes by itself, such as a full disk or a folder that is gone

// Sends the whole list to every open page, at once and whenever something in it changes.
@WebSocketGateway({ path: "/api/live" })
export class LiveGateway implements OnGatewayConnection, OnApplicationBootstrap, OnModuleDestroy {
  @WebSocketServer() private readonly server!: Server;
  private readonly from = new WeakMap<WebSocket, { req: IncomingMessage; level?: Level; last?: string }>();
  private soon?: NodeJS.Timeout;
  private look?: NodeJS.Timeout;

  onApplicationBootstrap() {
    shared.changed = () => { this.soon ??= setTimeout(() => this.send(), SOON); };
    this.look = setInterval(() => this.send(), LOOK);
  }

  onModuleDestroy() {
    shared.changed = undefined;
    clearTimeout(this.soon);
    clearInterval(this.look);
  }

  async handleConnection(page: WebSocket, req: IncomingMessage) {
    // A browser lets any website connect, and says which one it is.
    if (!member(req)) return page.close(1008);
    this.from.set(page, { req, level: member(req)?.level });
    page.on("error", console.error);
    page.on("close", () => watch(this.server.clients.size > 0));
    attend(page, () => { const who = member(req); return who?.level === "admin" ? who.id : undefined; });
    watch(true);
    this.show(page, await this.now());
  }

  private async now() {
    try {
      const data = await read();
      const { acts = [], trash, notify, pcs, bosses } = data;
      const jobs = await list(data);
      const own = { jobs, trash: trashView(trash), depots: depotViews(data) };
      return { own, pcs: pcsView(pcs, bosses, jobs), acts, ...together(pcs, own), notify: notifyView(notify), waiting: waiting() };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
  // Only the administrator sees where notices go and who wants to join.
  private show(page: WebSocket, now: Awaited<ReturnType<LiveGateway["now"]>>) {
    const from = this.from.get(page);
    if (!from || page.readyState !== WebSocket.OPEN) return;
    const all = member(from.req)?.level === "admin";
    const text = JSON.stringify({ ...now, own: undefined }, (key, value) => (!all && (key === "notify" || key === "waiting") ? undefined : value));
    if (text === from.last) return;
    from.last = text;
    page.send(text);
  }

  private async send() {
    this.soon = undefined;
    const far = wanted();
    if (!this.server.clients.size && !far) return; // nobody looks: a backup at night says this every second
    // Signed out or taken out meanwhile, or the dashboard was closed to other devices. Someone who may do more or less now starts anew as well.
    for (const page of this.server.clients) {
      const from = this.from.get(page);
      if (from && member(from.req)?.level !== from.level) page.close(1008);
    }
    const now = await this.now();
    if (far && "own" in now) await report(now.own).catch((e) => console.error("not told to the other PC", e));
    for (const page of this.server.clients) this.show(page, now);
  }
}
