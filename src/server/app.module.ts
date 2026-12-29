import { Module } from "@nestjs/common";
import { CheckController } from "./check.controller";
import { JobsController } from "./jobs.controller";
import { LiveGateway } from "./live.gateway";
import { LoginController } from "./login.controller";
import { NotifyController } from "./notify.controller";
import { SchedulerService } from "./scheduler.service";
import { SettingsController } from "./settings.controller";
import { VersionController } from "./version.controller";

@Module({
  controllers: [JobsController, CheckController, LoginController, NotifyController, SettingsController, VersionController],
  providers: [SchedulerService, LiveGateway],
})
export class AppModule {}
