import { Controller, Get, Query } from "@nestjs/common";
import { readActs } from "../lib/store";

const PAGE = 100;

@Controller("api/activity")
export class ActivityController {
  // What happened in the last year, newest first: the ones that come after the one with this id.
  @Get()
  async list(@Query("after") after?: string) {
    const all = await readActs();
    const from = all.findIndex((a) => a.id === after) + 1;
    return { acts: all.slice(from, from + PAGE), more: all.length > from + PAGE, remaining: Math.max(0, all.length - from - PAGE) };
  }
}
