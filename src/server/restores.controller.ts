import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { setPrePlace, setPreTemp } from "../lib/pre-place";
import { restoreGo, restoreNow, restoreView, stopRestore } from "../lib/restore";
import { holdersOf } from "../lib/restore-hold";
import { clearRestores } from "../lib/restore-log";
import { jobById, restoreReady, whereTo } from "../lib/restore-unpack";

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

// Backups put back to where they came from. Looking needs the level "view", deletion of records "delete", the rest "edit", see needs() in login.ts.
@Controller("api/restores")
export class RestoresController {
  @Get()
  look() {
    return restoreView();
  }

  @Delete()
  @HttpCode(200)
  clear(@Body() body: Record<string, unknown> = {}) {
    return clearRestores(body);
  }

  // Nothing is changed.
  @Get(":id/ready")
  ready(@Param("id") id: string, @Query("at") at?: string, @Query("place") place?: string, @Query("dir") dir?: string) {
    return restoreReady(id, at || undefined, place || undefined, dir || undefined);
  }

  // Whether the original folders can get another name right now, and who keeps them from it. Takes some seconds.
  @Get(":id/hold")
  async hold(@Param("id") id: string) {
    const job = await jobById(id);
    return holdersOf((await whereTo(job)).puts, job.service);
  }

  // Backs up what is there. The chosen file is tried out like any other one, see drills.controller.ts.
  @Post(":id/now")
  @HttpCode(200)
  async now(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    if (body.part !== "save") throw new Error("프로그램 버전업 필요"); // asked by an older dashboard, whose test was made here
    await restoreNow(id, text(body.at), text(body.place), true, "save");
    return { ok: true };
  }

  // Where the backup of part "save" goes from now on. kind "card": to the places of the card.
  @Put(":id/place")
  async place(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await setPrePlace(id, body);
    return { ok: true };
  }

  // The folder that it is made in first. Without dir: that of the card.
  @Put(":id/temp")
  async temp(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await setPreTemp(id, body);
    return { ok: true };
  }

  // The yes: the chosen one, whose test went well, is unpacked, checked and put in place.
  @Post(":id/go")
  @HttpCode(200)
  async go(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await restoreGo(id, body.save !== false, text(body.at), text(body.place));
    return { ok: true };
  }

  // Into a new folder in the one that is chosen, and the original stays as it is. A way of its own, so that an older version refuses it rather than restoring over the original.
  @Post(":id/into")
  @HttpCode(200)
  async into(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    const dir = text(body.dir);
    if (!dir) throw new Error("복원할 폴더 선택 필요");
    await restoreGo(id, false, text(body.at), text(body.place), dir);
    return { ok: true };
  }

  @Post(":id/stop")
  @HttpCode(200)
  async stop(@Param("id") id: string) {
    await stopRestore(id, "직접 중단");
    return { ok: true };
  }
}