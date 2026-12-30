import { Controller } from "@nestjs/common";

// The log files in data/logs. Only for who may do everything, see needs() in login.ts.
@Controller("api/logs")
export class LogsController {}
