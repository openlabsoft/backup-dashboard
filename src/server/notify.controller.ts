import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { firewall, openFirewall } from "../lib/firewall";
import { firstPort } from "../lib/phone-door";
import { read } from "../lib/store";
import { forgetNotify, linkDomain, linkPhone, saveNotify, saveNotifyLanguage, testNotify } from "../lib/notify";
import { type Way, WAYS } from "../lib/notify-base";
import { checkPhoneKey } from "../lib/notify-phone";
import { beginKakao, finishKakao } from "../lib/notify-kakao";
import { answerPage } from "./google";

const known = (way: string): Way => {
  const found = WAYS.find((one) => one === way);
  if (!found) throw new Error("없는 알림");
  return found;
};

const phonePort = async () => (await read()).notify?.phone?.port ?? firstPort();

@Controller("api/notify")
export class NotifyController {
  // Kakao's sign-in comes back here.
  @Get("kakao")
  back(@Req() req: Request, @Res() res: Response) {
    return answerPage(res, "카카오톡 연결 완료", () => finishKakao(new URL(req.originalUrl, "http://localhost").searchParams));
  }

  @Post("kakao/connect")
  @HttpCode(200)
  async connect() {
    return { url: await beginKakao() };
  }

  @Post("phone/check")
  @HttpCode(200)
  check() {
    return checkPhoneKey();
  }

  @Post("phone/link")
  @HttpCode(200)
  link(@Body() body: Record<string, unknown> = {}) {
    return linkPhone(body);
  }

  @Post("phone/domain")
  @HttpCode(200)
  domain(@Body() body: Record<string, unknown> = {}) {
    return linkDomain(body);
  }

  // The firewall of Windows in front of the port for phones from outside.
  @Get("phone/firewall")
  async firewall() {
    return { open: await firewall(await phonePort()) };
  }

  @Post("phone/firewall")
  @HttpCode(200)
  async openFirewall() {
    await openFirewall(await phonePort());
    return { open: true };
  }

  @Post(":way/test")
  @HttpCode(200)
  async test(@Param("way") way: string) {
    return { message: await testNotify(known(way)) };
  }

  @Put("language")
  async language(@Body() body: Record<string, unknown> = {}) {
    await saveNotifyLanguage(body.language);
    return { ok: true };
  }

  @Put(":way")
  async save(@Param("way") way: string, @Body() body: Record<string, unknown> = {}) {
    await saveNotify(known(way), body);
    return { ok: true };
  }

  @Delete(":way")
  async forget(@Param("way") way: string) {
    await forgetNotify(known(way));
    return { ok: true };
  }
}
