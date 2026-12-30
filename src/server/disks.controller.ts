import { Body, Controller, Get, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post } from "@nestjs/common";
import { check, clean, taskView, view } from "../lib/disks";
import { read } from "../lib/store";

const HOUR = 60 * 60 * 1000;

// How much room the backups take, and the deleting of old ones. Reading needs the level "view", everything else "delete", see needs() in login.ts.
@Controller("api/disks")
export class DisksController implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  // The free room is written down once a day, also when nobody looks.
  onApplicationBootstrap() {
    this.timer = setInterval(() => void read().then(({ jobs }) => (jobs.some((j) => !j.draft) ? view() : undefined)).catch((e) => console.error("disks not looked at", e)), HOUR);
    this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  @Get()
  async look() {
    return view();
  }

  // Looks whether these can be deleted, and what that gives. Nothing is changed.
  @Post("check")
  @HttpCode(200)
  check(@Body() body: Record<string, unknown> = {}) {
    const files = Array.isArray(body.files) ? body.files as Record<string, unknown>[] : [];
    return check(files.flatMap((f) => (typeof f?.job === "string" && typeof f.name === "string" ? [{ job: f.job, name: f.name }] : [])));
  }

  // Deletes what a check found to be all right.
  @Post("clean")
  @HttpCode(200)
  clean(@Body() body: Record<string, unknown> = {}) {
    return clean(String(body.id ?? ""));
  }

  @Get("task/:id")
  task(@Param("id") id: string) {
    return taskView(id);
  }
}
