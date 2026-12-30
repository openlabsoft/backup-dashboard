import { Controller, Delete, Get, HttpCode, Post, Query } from "@nestjs/common";
import { addAct, update as save } from "../lib/store";
import { cancelReserve, press } from "../lib/reserve";
import { version } from "../lib/version";

@Controller("api/version")
export class VersionController {
  // ?now=1 asks the repository at once instead of at most once a minute.
  @Get()
  look(@Query("now") now?: string) {
    return version(now !== undefined);
  }

  @Post()
  @HttpCode(200)
  async update() {
    const { reserved } = await press();
    if (!reserved) await save((d) => addAct(d, null, "버전업 누름")).catch(console.error); // the program ends right after this
    return { ok: true, reserved };
  }

  // Not after all, when it only waits.
  @Delete()
  async cancel() {
    await cancelReserve();
    return { ok: true };
  }
}
