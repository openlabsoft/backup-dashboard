import { All, Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post, Req, Res } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway } from "@nestjs/websockets";
import type { Request, Response } from "express";
import type { IncomingMessage } from "node:http";
import type { WebSocket } from "ws";
import { firewall, openFirewall } from "../lib/firewall";
import { isHere, member } from "../lib/login";
import { admit, forget, handOn, invite, join, leave, pageOf, startPcs, stopPcs, through } from "../lib/pcs";

const OK = { ok: true };

// Where the other PCs come in.
@WebSocketGateway({ path: "/api/link", maxPayload: 16 * 1024 * 1024 })
export class LinkGateway implements OnGatewayConnection, OnApplicationBootstrap, OnModuleDestroy {
  onApplicationBootstrap() { startPcs(); }
  onModuleDestroy() { stopPcs(); }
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

  // The same address as here, but for another PC: /api/pc/<id>/api/jobs. What it takes was looked at in main.ts, and is again on that PC.
  @All("pc/:id/*path")
  async there(@Req() req: Request, @Res() res: Response, @Param("id") id: string) {
    const url = req.originalUrl.replace(/^\/api\/pc\/[^/]+/i, "");
    const { level } = member(req)!;
    // Google comes back to the PC in front of the person, which is this one.
    const connects = req.method === "POST" && /^\/api\/jobs\/[\w-]+\/connect\/?$/i.test(url);
    const { status, body } = await through(id, level, req.method, url, connects ? { ...req.body, port: req.headers.host?.split(":")[1] ?? "80" } : req.body);
    if (connects && status < 400) handOn(id, level, (body as { url?: unknown } | null)?.url);
    res.status(status).json(body);
  }
}
