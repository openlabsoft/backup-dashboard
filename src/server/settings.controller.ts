import { Body, Controller, Get, Put } from "@nestjs/common";
import { autostart, setAutostart } from "../lib/autostart";

// Settings of the dashboard itself.
@Controller("api/settings")
export class SettingsController {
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
}
