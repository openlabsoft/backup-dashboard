import { Body, Controller, Get, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Post, Put, Query } from "@nestjs/common";
import { saveWeekly, sendWeeklyNow, startWeekly, stopWeekly } from "../lib/weekly-send";
import { composeDaily, readDay, saveDaily, sendDailyNow, startDaily, stopDaily } from "../lib/daily-send";

// The daily report: its settings, how it reads, and sending it right now. For the administrator, like all notices, see needs() in login.ts.
@Controller("api/daily")
export class DailyController implements OnApplicationBootstrap, OnModuleDestroy {
  onApplicationBootstrap() { startDaily(); }
  onModuleDestroy() { stopDaily(); }

  @Get()
  async look(@Query("day") day?: string) {
    const { long, short } = await composeDaily(readDay(day));
    return { long, short };
  }

  @Post("send")
  @HttpCode(200)
  async send(@Body() body: Record<string, unknown> = {}) {
    return { message: await sendDailyNow(readDay(body.day)) };
  }

  @Put()
  async save(@Body() body: Record<string, unknown> = {}) {
    await saveDaily(body);
    return { ok: true };
  }
}

// The weekly summary, in the same way.
@Controller("api/weekly")
export class WeeklyController implements OnApplicationBootstrap, OnModuleDestroy {
  onApplicationBootstrap() { startWeekly(); }
  onModuleDestroy() { stopWeekly(); }

  @Post("send")
  @HttpCode(200)
  async send() {
    return { message: await sendWeeklyNow() };
  }

  @Put()
  async save(@Body() body: Record<string, unknown> = {}) {
    await saveWeekly(body);
    return { ok: true };
  }
}
