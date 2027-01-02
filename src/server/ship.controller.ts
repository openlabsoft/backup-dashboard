import { Body, Controller, Get, HttpCode, type OnApplicationBootstrap, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { atLeast, member } from "../lib/login";
import { abort, type Accept, accept, clearParcels, closeOut, finish, leave, type Name, namesOf, offer, readPiece, stepOf, takeNames, there, writePiece } from "../lib/parcels";
import { ship, shipBatch, shipThere, shipView, stopShip } from "../lib/ship";
import type { Level } from "../lib/types";
import { wordsOf } from "./words-of";

const OK = { ok: true };
type Sent = Record<string, unknown>;
const words = (body: Sent) => { const { id = "", from = "", name = "", pc = "", to = "", depot = "", over } = wordsOf(body); return { id, from, name, pc, to, depot, over }; };
const pass = (body: Sent) => String(body.pass ?? "");

// Backup files to a copy store of another PC or in a cloud, see ship.ts. The first five are for the page, see also main.ts. All others are what one PC asks of another, and the pieces themselves are only for the program: see needs() in login.ts.
@Controller("api/ship")
export class ShipController implements OnApplicationBootstrap {
  onApplicationBootstrap() { void clearParcels(); }

  private go(req: Request, body: Sent, move: boolean) {
    const level = member(req)!.level as Level;
    if ((body.overwrite === true || body.over) && !atLeast(member(req), "delete")) throw new Error("삭제 권한 없음");
    if (Array.isArray(body.items)) return shipBatch(words(body), body.items, level, move, body.overwrite === true).then(() => OK);
    return ship(words(body), level, move).then(() => OK);
  }
  @Post("copy") @HttpCode(200) copy(@Req() req: Request, @Body() body: Sent = {}) { return this.go(req, body, false); }
  @Post("move") @HttpCode(200) move(@Req() req: Request, @Body() body: Sent = {}) { return this.go(req, body, true); }
  // What is there already, before it is asked whether it is overwritten.
  @Post("there") @HttpCode(200) look(@Req() req: Request, @Body() body: Sent = {}) { return shipThere(words(body), member(req)!.level as Level); }
  @Post("stop") @HttpCode(200) stop(@Body() body: Sent = {}) { stopShip(words(body).id); return OK; }
  @Get("state/:id") state(@Param("id") id: string) { return { copying: shipView(id) }; }

  @Post("offer") @HttpCode(200)
  async offer(@Body() body: Sent = {}) {
    return offer({ job: String(body.job ?? ""), from: String(body.from ?? ""), name: String(body.name ?? ""), lock: body.lock === true }, body.gone === true);
  }
  @Post("names") @HttpCode(200) names(@Body() body: Sent = {}) { return namesOf(pass(body), Number(body.from), body.take === undefined); }
  @Post("read") @HttpCode(200)
  async read(@Body() body: Sent = {}) {
    const piece = await readPiece(pass(body), Number(body.at));
    return "data" in piece ? { data: piece.data.toString("base64") } : piece;
  }
  @Post("close") @HttpCode(200) async close(@Body() body: Sent = {}) { await closeOut(pass(body)); return OK; }
  @Post("leave") @HttpCode(200) leave(@Body() body: Sent = {}) { return leave({ pass: pass(body), job: String(body.job ?? ""), from: String(body.from ?? ""), name: String(body.name ?? "") }); }

  @Post("accept") @HttpCode(200) accept(@Req() req: Request, @Body() body: Sent = {}) {
    if ((body.overwrite === true || body.over) && !atLeast(member(req), "delete")) throw new Error("삭제 권한 없음");
    return accept(body as Accept, { overwrite: body.overwrite === true, same: body.same === true, over: wordsOf(body).over });
  }
  @Post("standing") @HttpCode(200) standing(@Body() body: Sent = {}) { return there({ depot: String(body.depot ?? ""), job: String(body.job ?? ""), name: String(body.name ?? "") }); }
  @Post("list") @HttpCode(200) list(@Body() body: Sent = {}) { return takeNames(pass(body), Number(body.at), body.files as Name[]); }
  @Post("write") @HttpCode(200) write(@Body() body: Sent = {}) { return writePiece(pass(body), Number(body.at), Buffer.from(String(body.data ?? ""), "base64")); }
  @Post("finish") @HttpCode(200) finish(@Body() body: Sent = {}) { return finish(pass(body), String(body.sum ?? "")); }
  @Post("step") @HttpCode(200) step(@Body() body: Sent = {}) { return stepOf(pass(body)); }
  @Post("abort") @HttpCode(200) abort(@Body() body: Sent = {}) { return abort(pass(body)); }
}
