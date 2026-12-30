import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { drillNow, drillReady, leftDrills, removeDrill, stopDrillNow, waitingDrills } from "../lib/drill";
import { through } from "../lib/pcs";
import { clearSelection, remoteTests } from "../lib/test-hub";
import { clearTests, drillPage } from "../lib/drill-log";

// The restore drills there were, and one right now. Looking needs the level "view", deletion "delete", the rest "edit", see needs() in login.ts.
@Controller("api/drills")
export class DrillsController {
  @Get()
  async look(@Query("from") from?: string, @Query("tests") tests?: string) {
    const at = Number(from ?? 0);
    return { ...(await drillPage(Number.isSafeInteger(at) && at > 0 ? at : 0, tests === "1")), waits: waitingDrills(), ...(!at && { left: await leftDrills() }) };
  }

  @Get("remote")
  remote(@Query("pc") pc: string, @Query("from") offset?: string) {
    const from = Number(offset);
    return remoteTests(pc, Number.isSafeInteger(from) && from > 0 ? from : 0, through);
  }

  @Delete("selection")
  @HttpCode(200)
  selection(@Body() body: Record<string, unknown> = {}) {
    return clearSelection(body, through);
  }

  @Delete()
  @HttpCode(200)
  clear(@Body() body: Record<string, unknown>) {
    return clearTests(body);
  }

  // What is there to drill with, and whether there is room for it. Nothing is changed.
  @Get(":id/ready")
  ready(@Param("id") id: string, @Query("at") at?: string, @Query("place") place?: string, @Query("stored") stored?: string) {
    return drillReady(id, { at: at || undefined, ...(place !== undefined && { source: { place, name: stored ?? "" } }) });
  }

  @Post(":id/now")
  @HttpCode(200)
  async now(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await drillNow(id, { at: typeof body.at === "string" && body.at ? body.at : undefined, ...(body.place !== undefined && { source: { place: String(body.place), name: String(body.stored ?? "") } }) });
    return { ok: true };
  }

  // Switches the regular ones off and deletes what is left of any.
  @Post(":id/remove")
  @HttpCode(200)
  async remove(@Param("id") id: string) {
    await removeDrill(id);
    return { ok: true };
  }

  @Post(":id/stop")
  @HttpCode(200)
  async stop(@Param("id") id: string) {
    await stopDrillNow(id);
    return { ok: true };
  }
}
