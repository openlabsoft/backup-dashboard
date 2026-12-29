import { All, Body, Controller, Delete, Headers, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post, Req, Res } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway } from "@nestjs/websockets";
import type { Request, Response } from "express";
import type { IncomingMessage } from "node:http";
import type { WebSocket } from "ws";
import { member } from "../lib/login";
import { admit, forget, invite, join, leave, startPcs, stopPcs, through } from "../lib/pcs";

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

  @Post("pcs/join")
  @HttpCode(200)
  async join(@Body() body: Record<string, unknown> = {}) {
    await join(body.text);
    return OK;
  }

  @Delete("pcs/join")
  async leave() {
    await leave();
    return OK;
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
    const { status, body } = await through(id, member(req)!.level, req.method, url, req.body);
    res.status(status).json(body);
  }
}
