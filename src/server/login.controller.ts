import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { addKey, changePassword, isFirst, isHere, keysOf, lookForgotten, member, members, noCookie, reachView, removeKey, removeMember, setLevel, setReach, signIn, signUp } from "../lib/login";
import { canOpen } from "../lib/folder";
import { system } from "../lib/platform";

@Controller("api")
export class LoginController {
  @Get("login")
  async look(@Req() req: Request) {
    await lookForgotten();
    const who = member(req);
    return { first: isFirst(req), ...(who && { me: { name: who.name, level: who.level, here: isHere(req), opens: isHere(req) && canOpen(), system } }) };
  }

  @Post("login")
  @HttpCode(200)
  async enter(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: Record<string, unknown> = {}) {
    res.setHeader("set-cookie", await signIn(req, body.name, body.password));
    return { ok: true };
  }

  @Delete("login")
  leave(@Res({ passthrough: true }) res: Response) {
    res.setHeader("set-cookie", noCookie());
    return { ok: true };
  }

  @Post("signup")
  @HttpCode(200)
  async join(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: Record<string, unknown> = {}) {
    const cookie = await signUp(req, body);
    if (cookie) res.setHeader("set-cookie", cookie);
    return { waits: !cookie };
  }

  @Put("password")
  async password(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: Record<string, unknown> = {}) {
    res.setHeader("set-cookie", await changePassword(req, body));
    return { ok: true };
  }

  @Get("keys")
  keys(@Req() req: Request) {
    return keysOf(req);
  }

  @Post("keys")
  @HttpCode(200)
  async addKey(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    const key = await addKey(req, body);
    return { key, keys: keysOf(req) };
  }

  @Delete("keys/:id")
  async removeKey(@Req() req: Request, @Param("id") id: string) {
    await removeKey(req, id);
    return { keys: keysOf(req) };
  }

  @Get("members")
  all() {
    return members();
  }

  @Put("members/:id")
  async level(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await setLevel(id, body.level);
    return members();
  }

  @Delete("members/:id")
  async remove(@Param("id") id: string) {
    await removeMember(id);
    return members();
  }

  @Get("reach")
  reach() {
    return reachView();
  }

  @Put("reach")
  async change(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    if (!isHere(req)) throw new ForbiddenException("대시보드가 켜진 PC에서만 바꿀 수 있습니다.");
    await setReach(body.open === true);
    return reachView();
  }
}
