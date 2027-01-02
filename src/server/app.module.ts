import { Module } from "@nestjs/common";
import { ActivityController } from "./activity.controller";
import { CheckController } from "./check.controller";
import { DailyController, WeeklyController } from "./daily.controller";
import { DepotsController } from "./depots.controller";
import { DisksController } from "./disks.controller";
import { DrillsController } from "./drills.controller";
import { ExploreController } from "./explore.controller";
import { ExploreFreeController } from "./explore-free.controller";
import { ExploreMovesController } from "./explore-moves.controller";
import { FilesController } from "./files.controller";
import { JobsController } from "./jobs.controller";
import { LiveGateway } from "./live.gateway";
import { LoginController } from "./login.controller";
import { LogsController } from "./logs.controller";
import { McpController } from "./mcp.controller";
import { NotifyController } from "./notify.controller";
import { LinkGateway, PcsController } from "./pcs.controller";
import { PhonesController } from "./phones.controller";
import { SchedulerService } from "./scheduler.service";
import { RestoresController } from "./restores.controller";
import { SelfController } from "./self.controller";
import { SettingsController } from "./settings.controller";
import { ShipController } from "./ship.controller";
import { VersionController } from "./version.controller";
import { VirtualController } from "./virtual";

@Module({
  controllers: [ActivityController, JobsController, CheckController, DailyController, WeeklyController, DepotsController, DisksController, DrillsController, ExploreController, ExploreFreeController, ExploreMovesController, FilesController, LoginController, LogsController, McpController, NotifyController, PcsController, PhonesController, RestoresController, SelfController, SettingsController, ShipController, VersionController, VirtualController],
  providers: [SchedulerService, LiveGateway, LinkGateway],
})
export class AppModule {}
