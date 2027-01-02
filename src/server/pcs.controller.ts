import { All, Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post, Req, Res } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway } from "@nestjs/websockets";
import type { Request, Response } from "express";
import { once } from "node:events";
import type { IncomingMessage } from "node:http";
import type { WebSocket } from "ws";
import { firewall, openFirewall } from "../lib/firewall";
import { daysOf, dayTicket, scoped, tooOld, upgrade, whereOf } from "../lib/keep";
import { isHere, member } from "../lib/login";
import type { Level } from "../lib/types";
import { mayDeleteAll } from "./delete-all";
import { asDownload } from "./as-download";
import { admit, forget, handOn, invite, pageOf, startPcs, stateOf, stopPcs, through } from "../lib/pcs";
import { placeTitle } from "../lib/operations";
import { join, leave } from "../lib/pc-link";

const OK = { ok: true };
type Pass = { pass: string; name: string; size?: number };
const known = new Map<string, Pass & { at: number; from?: string }>(); // of other PCs, asked for here

// Where the other PCs come in.
@WebSocketGateway({ path: "/api/link", maxPayload: 16 * 1024 * 1024 })
export class LinkGateway implements OnGatewayConnection, OnApplicationBootstrap, OnModuleDestroy {
  onApplicationBootstrap() { startPcs(); }
  onModuleDestroy() { return stopPcs(); }
  handleConnection(socket: WebSocket, req: IncomingMessage) { void admit(socket, req).catch((e) => { console.error(e); socket.close(1011); }); }
}

@Controller("api")
export class PcsController {
  @Post("pcs/invite")
  @HttpCode(200)
  async invite(@Headers("host") host: string) {
    return { text: await invite(host) };
  }

  // Whether other PCs get through to this one.
  @Get("pcs/firewall")
  async look() {
    return { open: await firewall(), port: Number(process.env.PORT) };
  }

  // Windows asks for permission on the screen of this PC, so only from there.
  @Post("pcs/firewall")
  @HttpCode(200)
  async letIn(@Req() req: Request) {
    if (!isHere(req)) throw new ForbiddenException("대시보드가 켜진 PC에서만 변경 가능");
    await openFirewall();
    return { open: true };
  }

  @Post("pcs/join")
  @HttpCode(200)
  async join(@Body() body: Record<string, unknown> = {}) {
    await join(body.text);
    return OK;
  }

  @Delete("pcs/join/:id")
  async leave(@Param("id") id: string) {
    await leave(id);
    return OK;
  }

  // Where the dashboard of another PC is opened.
  @Get("pcs/:id/page")
  async page(@Param("id") id: string) {
    return { url: await pageOf(id) };
  }

  @Delete("pcs/:id")
  async forget(@Param("id") id: string) {
    await forget(id);
    return OK;
  }

  // A backup file from another PC, one piece after the other through the connection there is.
  private async pass(res: Response, id: string, level: Level, pass: string) {
    for (const [key, one] of known) if (Date.now() - one.at > 10 * 60 * 1000) known.delete(key);
    const one = known.get(pass);
    if (!one) throw new Error("내려받기 시간이 지남. 다시 내려받기 필요");
    known.delete(pass);
    asDownload(res, pass, one.name, one.size, id, one.from);
    try {
      for (;;) {
        const { status, body } = await through(id, level, "POST", `/api/jobs/download/${pass}/next`, {});
        if (status >= 400) throw new Error((body as { error?: string } | null)?.error ?? "처리 실패");
        const { data } = body as { data?: string };
        if (!data) return void res.end();
        if (res.destroyed) return void await through(id, level, "POST", `/api/jobs/download/${pass}/stop`, {});
        if (!res.write(Buffer.from(data, "base64"))) await Promise.race([once(res, "drain"), once(res, "close")]);
      }
    } catch (e) {
      console.error("download from the other PC broke off", e);
      res.destroy();
    }
  }

  // The same address as here, but for another PC: /api/pc/<id>/api/jobs. What it takes was looked at in main.ts, and is again on that PC.
  @All("pc/:id/*path")
  async there(@Req() req: Request, @Res() res: Response, @Param("id") id: string) {
    const url = req.originalUrl.replace(/^\/api\/pc\/[^/]+/i, "");
    const { level } = member(req)!;
    const retention = /^\/api\/disks\/retention\/(preview|apply)\/?$/i.exec(url.split("?")[0]);
    if (retention) {
      const where = whereOf(req.body?.where), days = daysOf(req.body);
      if (days && retention[1].toLowerCase() === "apply" && !dayTicket(req.body.token, where, days)) throw new Error(upgrade);
      // File management supplies its own explicit list. Disk cleanup requires a store-specific ticket.
      if (retention[1].toLowerCase() === "apply" && (where === "spot" || !Array.isArray(req.body.listed)) && !scoped(req.body.token, where)) throw new Error(tooOld);
    }
    const taken = req.method === "GET" && /^\/api\/jobs\/download\/([\w-]+)$/.exec(url)?.[1];
    if (taken) return this.pass(res, id, level, taken);
    // Google comes back to the PC in front of the person, which is this one.
    const connects = req.method === "POST" && /^\/api\/jobs\/[\w-]+\/connect\/?$/i.test(url);
    const { status, body } = await through(id, level, req.method, url, connects ? { ...req.body, port: req.headers.host?.split(":")[1] ?? "80" } : req.body, mayDeleteAll(req) ? "admin" : false);
    if (retention?.[1].toLowerCase() === "preview" && req.body.days) {
      const reply = body as { token?: string; error?: string } | null;
      if ((status < 400 && !dayTicket(reply?.token, req.body.where, req.body.days)) || status === 404 || reply?.error === "1 이상의 정수 입력 필요") throw new Error(upgrade);
    }
    if (status < 400 && req.method === "POST" && /\/download$/.test(url)) {
      const card = stateOf(id)?.jobs?.find((j) => url === `/api/jobs/${j.id}/download`);
      known.set((body as Pass).pass, { ...(body as Pass), at: Date.now(), from: placeTitle(card, String(req.body?.copyFrom ?? req.body?.place ?? "")) });
    }
    if (connects && status < 400) handOn(id, level, (body as { url?: unknown } | null)?.url);
    res.status(status).json(body);
  }
}
