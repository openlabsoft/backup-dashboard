import { Body, Controller, Get, HttpCode, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { about, find, linksOf, listOf, makeIn, roots, setStore } from "../lib/explore";
import { compareTwo } from "../lib/explore-compare";
import { insideOf } from "../lib/explore-count";
import { zipOf } from "../lib/explore-path";
import { zipAbout, zipList } from "../lib/explore-zip";
import { atLeast, member } from "../lib/login";

// The backup file explorer: what there is on this PC. Moving and the like is in explore-moves.controller.ts. How much each takes is in needs() in login.ts.
// whole: from the level "edit" on a member may look at the whole PC, as when a folder is chosen in the settings; below that only at the stores.
const whole = (req: Request) => atLeast(member(req), "edit");

@Controller("api/explore")
export class ExploreController {
  @Get("roots")
  roots(@Req() req: Request) { return roots(whole(req)); }
  @Post("list")
  @HttpCode(200)
  list(@Req() req: Request, @Body() body: Record<string, unknown> = {}) { return zipOf(body.path) ? zipList(body, whole(req)) : listOf(body, whole(req)); }
  @Post("find")
  @HttpCode(200)
  find(@Req() req: Request, @Body() body: Record<string, unknown> = {}) { return find(body, whole(req)); }
  @Post("about")
  @HttpCode(200)
  about(@Req() req: Request, @Body() body: Record<string, unknown> = {}) { return zipOf(body.path) ? zipAbout(body, whole(req)) : about(body, whole(req)); }
  @Post("compare")
  @HttpCode(200)
  compare(@Req() req: Request, @Body() body: Record<string, unknown> = {}) { return compareTwo(body, whole(req)); }
  @Post("inside")
  @HttpCode(200)
  inside(@Req() req: Request, @Body() body: Record<string, unknown> = {}) { return insideOf(body, whole(req)); }
  @Post("link")
  @HttpCode(200)
  link(@Req() req: Request, @Body() body: Record<string, unknown> = {}) { return linksOf(body, whole(req)); }
  @Post("folder")
  @HttpCode(200)
  folder(@Body() body: Record<string, unknown> = {}) { return makeIn(body); }
  @Post("store")
  @HttpCode(200)
  store(@Body() body: Record<string, unknown> = {}) { return setStore(body); }
}
