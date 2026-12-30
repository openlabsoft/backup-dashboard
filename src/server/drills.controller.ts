import { Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { drillNow, stopDrillNow, waitingDrills } from "../lib/drill";
import { drillPage } from "../lib/drill-log";

// The restore drills there were, and one right now. Looking needs the level "view", the rest "edit", see needs() in login.ts.
@Controller("api/drills")
export class DrillsController {
  @Get()
  async look(@Query("from") from?: string) {
    const at = Number(from ?? 0);
    return { ...(await drillPage(Number.isSafeInteger(at) && at > 0 ? at : 0)), waits: waitingDrills() };
  }

  @Post(":id/now")
  @HttpCode(200)
  async now(@Param("id") id: string) {
    await drillNow(id);
    return { ok: true };
  }

  @Post(":id/stop")
  @HttpCode(200)
  async stop(@Param("id") id: string) {
    await stopDrillNow(id);
    return { ok: true };
  }
}
