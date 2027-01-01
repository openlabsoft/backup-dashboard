import { Body, Controller, Delete, Header, Headers, HttpCode, HttpException, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { forgetPhone, invitePhone, pairPhone, Told } from "../lib/notify-phone";

@Controller("api/phones")
export class PhonesController {
  // Same authorization for the QR, Android handoff and typed code.
  @Post("code")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  code(@Headers("host") host: string, @Body("manual") manual?: boolean) {
    return invitePhone(host, manual === true);
  }

  // The app, without signing in: see main.ts.
  @Post("pair")
  @HttpCode(200)
  async pair(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    try {
      return await pairPhone(req, body);
    } catch (e) {
      throw e instanceof Told ? new HttpException(e.message, e.status) : e;
    }
  }

  @Delete(":id")
  async forget(@Param("id") id: string) {
    await forgetPhone(id);
    return { ok: true };
  }
}
