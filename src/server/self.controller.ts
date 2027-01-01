import { Body, Controller, Get, HttpCode, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { member } from "../lib/login";
import { asideFile, checkReturned, makeSelf, openFor, previewOf, readyReturned, restoreSelf, unlockFor } from "../lib/self-backup";
import { selfView, setKeep } from "../lib/self-keep";
import { addAct, update } from "../lib/store";
import { nameIt } from "./as-download";

// The backup of the dashboard itself. Only for an administrator of this very dashboard: not from the page of another PC.
const own = (req: Request) => { if (!member(req)?.id) throw new Error("이 PC의 대시보드에서만 가능"); };
const MOST = 200 * 1024 ** 2; // bytes of a file
let coming: { id: string; parts: Buffer[]; size: number } | undefined; // the one on its way

@Controller("api/self")
export class SelfController {
  @Get()
  async look(@Req() req: Request) {
    own(req);
    return selfView();
  }

  // password: locks the passwords and connections that go along. Without one they are left out.
  @Post("make")
  async make(@Req() req: Request, @Res() res: Response, @Body() body: Record<string, unknown> = {}) {
    own(req);
    const password = typeof body.password === "string" ? body.password : "", { name, bytes } = await makeSelf(password);
    await update((d) => addAct(d, null, `대시보드 백업 파일 내려받기${password ? " (암호로 잠근 비밀번호 포함)" : ""}`));
    nameIt(res, name, bytes.length);
    res.status(200).end(bytes);
  }

  @Put("keep")
  async keep(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    own(req);
    if (typeof body.on !== "boolean") throw new Error("켜기 또는 끄기 값 필요");
    await setKeep(body.on, body.dir);
    return selfView();
  }

  // The file comes in parts, each as text: only JSON is taken, see main.ts. upload: none for the first part. Opened with the last one.
  @Post("open")
  @HttpCode(200)
  async open(@Req() req: Request, @Body() { upload, part, last }: { upload?: unknown; part?: unknown; last?: unknown } = {}) {
    own(req);
    if (!upload) coming = { id: randomUUID(), parts: [], size: 0 };
    const its = coming;
    if (!its || (upload && its.id !== upload) || typeof part !== "string") throw new Error("파일을 다시 선택 필요");
    const bytes = Buffer.from(part, "base64");
    if ((its.size += bytes.length) > MOST) { coming = undefined; throw new Error("파일이 너무 큼"); }
    its.parts.push(bytes);
    if (last !== true) return { upload: its.id };
    coming = undefined;
    return openFor(Buffer.concat(its.parts));
  }
  // What was put aside before something was restored.
  @Post("open/before")
  @HttpCode(200)
  async before(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    own(req);
    return openFor(await asideFile(body.name));
  }

  @Post("look")
  @HttpCode(200)
  async preview(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    own(req);
    if (typeof body.password === "string" && body.password) await unlockFor(body.token, body.password);
    return previewOf(body.token);
  }

  @Post("restore")
  @HttpCode(200)
  async restore(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    own(req);
    return restoreSelf(body.token);
  }

  // Cards that came out of a file: what of them is on this PC, and switching them on.
  @Post("check")
  @HttpCode(200)
  async check(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    own(req);
    return { cards: await checkReturned(body.ids) };
  }
  @Post("ready")
  @HttpCode(200)
  async ready(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    own(req);
    return readyReturned(body.ids, body.off === true);
  }
}
