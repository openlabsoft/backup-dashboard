import { Module } from "@nestjs/common";
import { ActivityController } from "./activity.controller";
import { CheckController } from "./check.controller";
import { DailyController } from "./daily.controller";
import { DepotsController } from "./depots.controller";
import { DisksController } from "./disks.controller";
import { DrillsController } from "./drills.controller";
import { JobsController } from "./jobs.controller";
import { LiveGateway } from "./live.gateway";
import { LoginController } from "./login.controller";
import { LogsController } from "./logs.controller";
import { McpController } from "./mcp.controller";
import { NotifyController } from "./notify.controller";
import { LinkGateway, PcsController } from "./pcs.controller";
import { SchedulerService } from "./scheduler.service";
import { SettingsController } from "./settings.controller";
import { ShipController } from "./ship.controller";
import { VersionController } from "./version.controller";

@Module({
  controllers: [ActivityController, JobsController, CheckController, DailyController, DepotsController, DisksController, DrillsController, LoginController, LogsController, McpController, NotifyController, PcsController, SettingsController, ShipController, VersionController],
  providers: [SchedulerService, LiveGateway, LinkGateway],
})
export class AppModule {}
