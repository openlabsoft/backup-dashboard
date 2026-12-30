import { Controller, Get } from "@nestjs/common";
import { records } from "../lib/records-read";

// What was done on this PC, for the page "기록". None of what the program itself has to say, which is only in data/logs. Only for who may do everything, see needs() in login.ts.
@Controller("api/logs")
export class LogsController {
  @Get("records")
  async records() {
    return { records: await records() };
  }
}
