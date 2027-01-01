import { Body, Controller, HttpCode, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { copyView, stopCopy } from "../lib/copies";
import { carryOut, outThere } from "../lib/disk-moves";
import { carryAll, checkAll, rename } from "../lib/explore-moves";
import { marksOf, sweep, unmake } from "../lib/explore-undo";
import { atLeast, member } from "../lib/login";
import { wordsOf } from "./words-of";

// What the backup file explorer does with backup files and with folders that hold nothing else.
@Controller("api/explore")
export class ExploreMovesController {
  @Post("check")
  @HttpCode(200)
  check(@Body() body: Record<string, unknown> = {}) { return checkAll(body); }
  @Post("carry")
  @HttpCode(200)
  carry(@Req() req: Request, @Body() body: Record<string, unknown> = {}) { return carryAll(body, atLeast(member(req), "delete")); }
  // One backup file into a folder outside of the stores.
  @Post("out")
  @HttpCode(200)
  async out(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    if ((body.move === true || body.over) && !atLeast(member(req), "delete")) throw new Error("삭제 권한 없음");
    await carryOut(String(body.id ?? ""), wordsOf(body), body.move === true);
    return { ok: true };
  }
  @Post("out/there")
  @HttpCode(200)
  there(@Body() body: Record<string, unknown> = {}) { return outThere(String(body.id ?? ""), wordsOf(body)); }
  @Post("out/state")
  @HttpCode(200)
  state(@Body() body: Record<string, unknown> = {}) { return { copying: copyView(String(body.id ?? "")) }; }
  @Post("out/stop")
  @HttpCode(200)
  stop(@Body() body: Record<string, unknown> = {}) { stopCopy(String(body.id ?? "")); return { ok: true }; }
  @Post("rename")
  @HttpCode(200)
  rename(@Body() body: Record<string, unknown> = {}) { return rename(body); }
  // For undoing what was just done. The files go back by the addresses that they came by.
  @Post("undo/marks")
  @HttpCode(200)
  marks(@Body() body: Record<string, unknown> = {}) { return marksOf(body); }
  @Post("undo/folder")
  @HttpCode(200)
  unmake(@Body() body: Record<string, unknown> = {}) { return unmake(body); }
  @Post("undo/sweep")
  @HttpCode(200)
  sweep(@Body() body: Record<string, unknown> = {}) { return sweep(body); }
}
