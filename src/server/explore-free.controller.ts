import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { beginFree, checkFree, freeTask, renameFree, stopFree } from "../lib/explore-free";
import { beginZip, checkZip, isZip } from "../lib/explore-zip";

// Changing what lies outside of the stores. Only an administrator gets here, see needs() in login.ts, and only with the check of the page on, which every request has to say. The phone has no way here.
const asked = (body: Record<string, unknown>) => { if (body.edit !== true) throw new Error("저장소 아닌 폴더 편집 꺼짐"); return body; };

@Controller("api/explore/free")
export class ExploreFreeController {
  @Post("check")
  @HttpCode(200)
  check(@Body() body: Record<string, unknown> = {}) { return isZip(asked(body)) ? checkZip(body) : checkFree(body); }
  @Post("begin")
  @HttpCode(200)
  begin(@Body() body: Record<string, unknown> = {}) { return isZip(asked(body)) ? beginZip(body) : beginFree(body); }
  @Post("rename")
  @HttpCode(200)
  rename(@Body() body: Record<string, unknown> = {}) { return renameFree(asked(body)); }
  @Post("task")
  @HttpCode(200)
  task(@Body() body: Record<string, unknown> = {}) { return freeTask(body); }
  @Post("stop")
  @HttpCode(200)
  stop(@Body() body: Record<string, unknown> = {}) { return stopFree(body); }
}
