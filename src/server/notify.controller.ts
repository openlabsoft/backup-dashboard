import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { forgetNotify, saveNotify, saveNotifyLanguage, testNotify } from "../lib/notify";
import { type Way, WAYS } from "../lib/notify-base";
import { beginKakao, finishKakao } from "../lib/notify-kakao";
import { answerPage } from "./google";

const known = (way: string): Way => {
  const found = WAYS.find((one) => one === way);
  if (!found) throw new Error("없는 알림입니다.");
  return found;
};

@Controller("api/notify")
export class NotifyController {
  // Kakao's sign-in comes back here.
  @Get("kakao")
  back(@Req() req: Request, @Res() res: Response) {
    return answerPage(res, "카카오톡에 연결했습니다.", () => finishKakao(new URL(req.originalUrl, "http://localhost").searchParams));
  }

  @Post("kakao/connect")
  @HttpCode(200)
  async connect() {
    return { url: await beginKakao() };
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
