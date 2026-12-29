import { Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { startScheduler } from "../lib/engine";
import { watchStop } from "../lib/stop";

// Starts the clock with the program, once.
@Injectable()
export class SchedulerService implements OnApplicationBootstrap {
  async onApplicationBootstrap() {
    await watchStop();
    await startScheduler().catch((e) => console.error("scheduler did not start", e));
  }
}
