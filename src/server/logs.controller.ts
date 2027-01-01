import { Body, Controller, Get, HttpCode, Post, Put, Query } from "@nestjs/common";
import { MAXES, maxOf, YEARS, yearsAgo } from "../lib/records";
import { numbersOf } from "../lib/pages";
import { clearSelection, forgetOldest, howMany, recordCards, recordCounts, recordPage, records, selection } from "../lib/records-read";
import type { Wanted } from "../lib/record-pages";
import { addAct, forgetRecords, read, update } from "../lib/store";

// What was done on this PC, for the page "기록". None of what the program itself has to say, which is only in data/logs. Only for who may do everything, see needs() in login.ts.
@Controller("api/logs")
export class LogsController {
  @Get("records")
  records() {
    return records();
  }

  // The same in pages, with the restore drills among them.
  @Get("page")
  page(@Query() { after, ...wanted }: Wanted & { after?: string } = {}) {
    return recordPage(wanted, after);
  }
  @Get("cards")
  cards(@Query("after") after?: string) {
    return recordCards(after);
  }
  @Get("counts")
  counts(@Query("from") from?: string, @Query("old") old?: string) {
    return recordCounts(numbersOf(from, 100), numbersOf(old, 100));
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

  @Get("keep")
  async kept() {
    const { records } = await read();
    return { years: records?.years ?? 0, max: maxOf(records) };
  }

  // For how many years they are kept from now on: 0 for good. And how many at most: 0 for any number. A page of an older version does not say that.
  @Put("keep")
  async keep(@Body() body: { years?: unknown; max?: unknown } = {}) {
    const { years, max } = body;
    if (typeof years !== "number" || !Number.isInteger(years) || years < 0 || years > YEARS) throw new Error(`햇수는 1에서 ${YEARS} 사이`);
    if (max !== undefined && (typeof max !== "number" || !MAXES.includes(max))) throw new Error("기록 최대 개수 확인 필요");
    await update((d) => { const most = max ?? maxOf(d.records); if ((d.records?.years ?? 0) !== years || maxOf(d.records) !== most) { d.records = { ...d.records, years, max: most }; addAct(d, null, "기록 보관 변경"); } });
    if (years) await forgetRecords(yearsAgo(years), true);
    await forgetOldest();
    return { ok: true };
  }
}
