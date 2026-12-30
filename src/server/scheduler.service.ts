import { Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { moveStores } from "../lib/copies";
import { splitDepots } from "../lib/depots";
import { startScheduler } from "../lib/engine";
import { watchStop } from "../lib/stop";

// Starts the clock with the program, once.
@Injectable()
export class SchedulerService implements OnApplicationBootstrap {
  async onApplicationBootstrap() {
    await watchStop();
    await moveStores().catch((e) => console.error("copy stores not moved", e));
    await splitDepots().catch((e) => console.error("shared stores not split", e));
    await startScheduler().catch((e) => console.error("scheduler did not start", e));
  }
}
