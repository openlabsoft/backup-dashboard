import { Body, Controller, Get, HttpCode, Post, Put } from "@nestjs/common";
import { YEARS, yearsAgo } from "../lib/records";
import { clearSelection, howMany, records, selection } from "../lib/records-read";
import { addAct, forgetRecords, update } from "../lib/store";

// What was done on this PC, for the page "기록". None of what the program itself has to say, which is only in data/logs. Only for who may do everything, see needs() in login.ts.
@Controller("api/logs")
export class LogsController {
  @Get("records")
  records() {
    return records();
  }

  // Separate routes: a client cannot mistake a timestamp-only server for an exact one.
  @Get("selection")
  selection() {
    return selection();
  }

  @Post("clear-selection")
  @HttpCode(200)
  clearSelection(@Body() body: { revision?: unknown; keep?: unknown } = {}) {
    return clearSelection(body);
  }

  // Takes away what is older than that, once. Never a backup file: see forgetRecords.
  @Post("clear")
  @HttpCode(200)
  async clear(@Body() body: { before?: unknown } = {}) {
    const wanted = typeof body.before === "string" ? Date.parse(body.before) : NaN;
    if (!Number.isFinite(wanted)) throw new Error("언제까지 지울지 필요");
    const before = Math.min(wanted, Date.now()), was = await howMany();
    await forgetRecords(before, false);
    const gone = was - await howMany();
    if (gone > 0) await update((d) => addAct(d, null, `기록 ${gone.toLocaleString("ko")}개 지움`, "did", undefined, { kind: "settings" }));
    return { gone };
  }

  // For how many years they are kept from now on: 0 for good.
  @Put("keep")
  async keep(@Body() body: { years?: unknown } = {}) {
    const { years } = body;
    if (typeof years !== "number" || !Number.isInteger(years) || years < 0 || years > YEARS) throw new Error(`햇수는 1에서 ${YEARS} 사이`);
    await update((d) => { if ((d.records?.years ?? 0) !== years) { d.records = { ...d.records, years }; addAct(d, null, "기록 보관 변경"); } });
    if (years) await forgetRecords(yearsAgo(years), true);
    return { ok: true };
  }
}
