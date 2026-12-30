import { Body, Controller, Get, HttpCode, Post, Put } from "@nestjs/common";
import { autostart, setAutostart } from "../lib/autostart";
import { limitsNow } from "../lib/limits";
import { machine } from "../lib/machine";
import { addAct, read, update } from "../lib/store";
import { stop } from "../lib/stop";
import { parseLimits } from "../lib/validate";

// Settings of the dashboard itself.
@Controller("api/settings")
export class SettingsController {
  @Get("pc")
  pc() {
    return machine();
  }

  @Get("autostart")
  async look() {
    return { on: await autostart() };
  }

  @Put("autostart")
  async change(@Body() body: { on?: unknown } = {}) {
    if (typeof body.on !== "boolean") throw new Error("켜기 또는 끄기 값 필요");
    const message = await setAutostart(body.on);
    return { on: await autostart(), message };
  }

  // Developer mode: a new version is looked for all the time.
  @Get("dev")
  async dev() {
    return { on: !!(await read()).dev };
  }

  @Put("dev")
  async setDev(@Body() body: { on?: unknown } = {}) {
    if (typeof body.on !== "boolean") throw new Error("켜기 또는 끄기 값 필요");
    const on = body.on;
    await update((d) => { d.dev = on; addAct(d, null, `개발 모드를 ${on ? "켜짐" : "꺼짐"}.`); });
    return { on };
  }

  @Post("stop")
  @HttpCode(200)
  async stop() {
    await stop();
    return { ok: true };
  }

  // How much can be entered in the settings of a backup.
  @Get("limits")
  async limits() {
    await read();
    return limitsNow();
  }

  @Put("limits")
  async limit(@Body() body: Record<string, unknown> = {}) {
    const limits = parseLimits(body), what = body.hours !== undefined ? "백업 최대 시간 변경" : body.again !== undefined ? "새 버전 확인 재시도 횟수 변경" : "개수 제한 변경";
    await update((d) => { d.limits = limits; addAct(d, null, what); });
    return this.limits();
  }
}
