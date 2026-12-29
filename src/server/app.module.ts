import { Module } from "@nestjs/common";
import { ActivityController } from "./activity.controller";
import { CheckController } from "./check.controller";
import { JobsController } from "./jobs.controller";
import { LiveGateway } from "./live.gateway";
import { LoginController } from "./login.controller";
import { McpController } from "./mcp.controller";
import { NotifyController } from "./notify.controller";
import { SchedulerService } from "./scheduler.service";
import { SettingsController } from "./settings.controller";
import { VersionController } from "./version.controller";

@Module({
  controllers: [ActivityController, JobsController, CheckController, LoginController, McpController, NotifyController, SettingsController, VersionController],
  providers: [SchedulerService, LiveGateway],
})
export class AppModule {}
