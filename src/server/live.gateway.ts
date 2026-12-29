import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { IncomingMessage } from "node:http";
import { type Server, WebSocket } from "ws";
import { list } from "../lib/engine";
import { member, waiting } from "../lib/login";
import { notifyView } from "../lib/notify";
import { read, shared, trashView } from "../lib/store";
import type { Level } from "../lib/types";

const SOON = 50; // ms: changes that come together are sent together
const LOOK = 5000; // ms: for what changes by itself, such as a full disk or a folder that is gone

// Sends the whole list to every open page, at once and whenever something in it changes.
@WebSocketGateway({ path: "/api/live" })
export class LiveGateway implements OnGatewayConnection, OnApplicationBootstrap, OnModuleDestroy {
  @WebSocketServer() private readonly server!: Server;
  private readonly from = new WeakMap<WebSocket, { req: IncomingMessage; level?: Level }>();
  private last = "";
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
    page.send(this.of(await this.now(), req));
  }

  private async now() {
    try {
      const data = await read();
      const { acts = [], trash, notify } = data;
      return { jobs: await list(data), acts, trash: trashView(trash), notify: notifyView(notify), waiting: waiting() };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
  // Only the administrator sees where notices go and who wants to join.
  private of(now: Awaited<ReturnType<LiveGateway["now"]>>, req: IncomingMessage) {
    const all = member(req)?.level === "admin";
    return JSON.stringify(now, (key, value) => (!all && (key === "notify" || key === "waiting") ? undefined : value));
  }

  private async send() {
    this.soon = undefined;
    if (!this.server.clients.size) return; // nobody looks: a backup at night says this every second
    // Signed out or taken out meanwhile, or the dashboard was closed to other devices. Someone who may do more or less now starts anew as well.
    for (const page of this.server.clients) {
      const from = this.from.get(page);
      if (from && member(from.req)?.level !== from.level) page.close(1008);
    }
    const now = await this.now();
    const text = JSON.stringify(now);
    if (text === this.last) return;
    this.last = text;
    for (const page of this.server.clients) if (page.readyState === WebSocket.OPEN) page.send(this.of(now, this.from.get(page)!.req));
  }
}
