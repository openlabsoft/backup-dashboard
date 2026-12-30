import { Body, Controller, Delete, HttpCode, Param, Post, Put } from "@nestjs/common";
import { removeDepot, renameDepot, saveDepot, shareFrom } from "../lib/depots";
import { text } from "../lib/validate";

const OK = { ok: true };

// Stores that all backups of this PC can use. For the administrator: a change here changes several backups. What there is comes with everything else, see live.gateway.ts.
@Controller("api/depots")
export class DepotsController {
  // From a place that a backup has already.
  @Post()
  @HttpCode(200)
  async share(@Body() body: Record<string, unknown> = {}) {
    return shareFrom(text(body.from), { place: text(body.place) || undefined, store: text(body.store) || undefined }, text(body.name));
  }

  // A new one, or a change. Only its name with { called }.
  @Put(":id")
  async save(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    if (typeof body.called !== "string") return { ...OK, ...(await saveDepot(id, body)) };
    await renameDepot(id, text(body.called));
    return OK;
  }

  @Delete(":id")
  async remove(@Param("id") id: string) {
    await removeDepot(id);
    return OK;
  }
}
