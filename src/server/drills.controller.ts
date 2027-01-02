import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Query } from "@nestjs/common";
import { liveBox, lookDocking, setDocking, turnBox } from "../lib/drill-live";
import { versionsFor } from "../lib/drill-versions";
import { closeWork, docking, dockPcs, doWork, dropKept, endWork, openWork, seeBox, seeWork, stepWork, writeWork } from "../lib/drill-dock";
import { lookFor } from "../lib/drill-box";
import { isBoxed } from "../lib/drill-kinds";
import { wayOf } from "../lib/validate";
import { drillDock, drillNow, dropDrillNow, drillReady, leftDrills, liveDrill, removeDrill, stopDrillNow, turnDrill, waitingDrills } from "../lib/drill";
import { through } from "../lib/pcs";
import { clearSelection, remoteTests } from "../lib/test-hub";
import { clearTests, drillPage } from "../lib/drill-log";
import { drillMarks, drillsPage, drillSums } from "../lib/drill-pages";

// The restore drills there were, and one right now. Looking needs the level "view", deletion "delete", the rest "edit", see needs() in login.ts.
@Controller("api/drills")
export class DrillsController {
  @Get()
  async look(@Query("from") from?: string, @Query("tests") tests?: string, @Query("after") after?: string) {
    const at = Number(from ?? 0);
    return { ...(await drillPage(Number.isSafeInteger(at) && at > 0 ? at : 0, tests === "1", after)), waits: waitingDrills(), ...(!at && { left: await leftDrills() }) };
  }

  // The same in pages, of this PC or of another one.
  @Get("page")
  page(@Query() { after, ...of }: Record<string, string | undefined> = {}) {
    return drillsPage(of, through, after);
  }
  @Get("sums")
  sums(@Query() { after, fresh, ...of }: Record<string, string | undefined> = {}) {
    return drillSums(of, through, fresh === "yes", after);
  }
  @Get("marks")
  marks(@Query("jobs") jobs = "", @Query("pc") pc?: string) {
    return drillMarks(jobs.split(","), { pc }, through);
  }

  @Get("remote")
  remote(@Query("pc") pc: string, @Query("from") offset?: string, @Query("after") after?: string) {
    const from = Number(offset);
    return remoteTests(pc, Number.isSafeInteger(from) && from > 0 ? from : 0, through, after);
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

  // Whose Docker can be used for the backups of this PC, and how it stands with one of them.
  @Get("docks")
  docks() { return dockPcs(); }
  @Get(":id/dock")
  dock(@Param("id") id: string, @Query("dock") pc = "", @Query("at") at?: string, @Query("more") more?: string, @Query("set") set?: string) { return drillDock(id, pc, at || undefined, more === "yes", set === "yes"); }
  // Other versions of its program that a backup can be tried out with.
  @Get(":id/versions")
  versions(@Param("id") id: string, @Query("at") at?: string) { return versionsFor(id, at || undefined); }
  // How the containers of that Docker are switched on.
  @Get(":id/docking")
  docking(@Param("id") id: string, @Query("dock") pc = "") { return docking(pc, id); }
  @Post(":id/docking")
  @HttpCode(200)
  setDocking(@Param("id") id: string, @Query("dock") pc = "", @Body() body: Record<string, unknown> = {}) { return docking(pc, id, body); }
  // The container of its test, while that runs.
  @Get(":id/box")
  seen(@Param("id") id: string) { return seeBox(id); }

  // What a PC that looks after this one asks of the Docker here, only from program to program: see drill-dock.ts, main.ts and pc-link.ts.
  @Post("box/:what")
  @HttpCode(200)
  box(@Param("what") what: string, @Body() body: Record<string, unknown> = {}): unknown {
    const pass = String(body.pass ?? "");
    if (what === "look") {
      const { type } = body;
      if (!isBoxed(type)) throw new Error("도커 복원이 없는 종류");
      return lookFor(type, body.version === undefined ? undefined : String(body.version), body.more === true);
    }
    if (what === "open") return openWork(body.spec as Parameters<typeof openWork>[0]);
    if (what === "do") return doWork(pass, String(body.what), body.options as Record<string, unknown>);
    if (what === "write") return writeWork(pass, Number(body.at), Buffer.from(String(body.data ?? ""), "base64"));
    if (what === "end") return endWork(pass);
    if (what === "step") return stepWork(pass);
    if (what === "see") return seeWork(pass);
    if (what === "close") return closeWork(pass, body.keep === true);
    if (what === "drop") return dropKept("", String(body.name)).then(() => ({ ok: true }));
    if (what === "live") return liveBox(String(body.name));
    if (what === "turn") return turnBox(String(body.name), body.on === true);
    if (what === "setup") {
      const { card, set } = body;
      if (typeof card !== "string" || !card || card.length > 200) throw new Error("잘못된 요청");
      const type = isBoxed(body.type) ? body.type : undefined;
      return set && typeof set === "object" ? setDocking(card, set as Record<string, unknown>, type) : lookDocking(card, type);
    }
    throw new NotFoundException();
  }

  // What is there to drill with, and whether there is room for it. Nothing is changed.
  @Get(":id/ready")
  ready(@Param("id") id: string, @Query("at") at?: string, @Query("place") place?: string, @Query("stored") stored?: string) {
    return drillReady(id, { at: at || undefined, ...(place !== undefined && { source: { place, name: stored ?? "" } }) });
  }

  @Post(":id/now")
  @HttpCode(200)
  async now(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await drillNow(id, { at: typeof body.at === "string" && body.at ? body.at : undefined, ...(body.place !== undefined && { source: { place: String(body.place), name: String(body.stored ?? "") } }), ...(body.how !== undefined && { way: wayOf(body.how, body.dock, body.keep, body.on, body.folder) }) });
    return { ok: true };
  }

  // Whether the container that a test left is on, and where its program answers. Then it is switched on or off.
  @Get(":id/kept/:test")
  live(@Param("id") id: string, @Param("test") test: string) { return liveDrill(id, test); }
  @Post(":id/kept/:test")
  @HttpCode(200)
  async turn(@Param("id") id: string, @Param("test") test: string, @Body() body: { on?: unknown } = {}) {
    if (typeof body.on !== "boolean") throw new Error("잘못된 요청");
    await turnDrill(id, test, body.on);
    return { ok: true };
  }

  // What a test left on purpose goes.
  @Delete(":id/kept/:test")
  @HttpCode(200)
  async drop(@Param("id") id: string, @Param("test") test: string) {
    await dropDrillNow(id, test);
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
