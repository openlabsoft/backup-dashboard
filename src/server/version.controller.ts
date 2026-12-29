import { Controller, Get, HttpCode, Post, Query } from "@nestjs/common";
import { addAct, update as save } from "../lib/store";
import { update, version } from "../lib/version";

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
    await update();
    await save((d) => addAct(d, null, "버전업을 눌렀습니다.")).catch(console.error); // the program ends right after this
    return { ok: true };
  }
}
