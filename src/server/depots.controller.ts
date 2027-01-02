import { Body, Controller, Delete, HttpCode, Param, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { openDepot, removeDepot, renameDepot, saveDepot, shareFrom } from "../lib/depots";
import { DEPOT } from "../lib/depot-place";
import { atLeast, isHere, member } from "../lib/login";
import { placesOf } from "../lib/places";
import { storesPeer } from "../lib/relay-stores";
import { text } from "../lib/validate";
import { learnWays } from "../lib/ways";

const OK = { ok: true };

// Stores that all backups of this PC can use. For the administrator: a change here changes several backups. What there is comes with everything else, see live.gateway.ts.
@Controller("api/depots")
export class DepotsController {
  // From a place that a backup has already.
  @Post()
  @HttpCode(200)
  async share(@Body() body: Record<string, unknown> = {}) {
    return shareFrom(text(body.from), { place: text(body.place) || undefined, store: text(body.store) || undefined, empty: body.empty === true }, text(body.name));
  }

  // A change from the phone that is connected with another PC, see relay-stores.ts.
  @Post("phone")
  @HttpCode(200)
  async phone(@Req() req: Request, @Body() { body }: { body?: Record<string, unknown> } = {}) {
    const who = member(req);
    if (who?.id !== "" || req.headers["x-backup-phone"] !== "read" || !atLeast(who, "admin") || !body) throw new Error("권한 없음");
    return storesPeer(body);
  }

  // A new one, or a change. Only its name with { called }.
  @Put(":id")
  async save(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    if (typeof body.called !== "string") {
      const said = await saveDepot(id, body);
      void learnWays((one) => one.id === DEPOT + id || placesOf(one).some((p) => p.depot?.id === id));
      return { ...OK, ...said };
    }
    await renameDepot(id, text(body.called));
    return OK;
  }

  // Shows its folder in a window. Only for who sits in front of this PC, and never for one that asks through another PC.
  @Post(":id/open")
  @HttpCode(200)
  async open(@Param("id") id: string, @Req() req: Request) {
    if (!isHere(req) || req.headers["x-backup-inside"] !== undefined) throw new Error("대시보드가 켜진 PC의 화면에서만 가능");
    await openDepot(id);
    return OK;
  }

  @Delete(":id")
  async remove(@Param("id") id: string) {
    await removeDepot(id);
    return OK;
  }
}
