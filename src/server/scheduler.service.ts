import { Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { startScheduler } from "../lib/engine";

// Starts the clock with the program, once.
@Injectable()
export class SchedulerService implements OnApplicationBootstrap {
  async onApplicationBootstrap() {
    await startScheduler().catch((e) => console.error("scheduler did not start", e));
  }
}
