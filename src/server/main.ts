import { listPages } from "./list-pages";
import { settlePuts } from "../lib/explore-put";
import { startRelay } from "../lib/relay";
import { pipeline } from "node:stream/promises";
import { startDoor } from "../lib/phone-door";
import { takePhoneDownload } from "../lib/relay-download";
import { takePhoneIp } from "../lib/relay-ip";
import { takePhoneSend } from "../lib/relay-send";
import { nameIt } from "./as-download";
import { runNow } from "./jobs.controller";
import { ConsoleLogger, type LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { WsAdapter } from "@nestjs/platform-ws";
import type { NextFunction, Request, Response } from "express";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import "reflect-metadata";
import { as } from "../lib/actor";
import { atLeast, isHere, isOpen, isOwn, loadLogin, member, needs } from "../lib/login";
import { keepLog, log, warn } from "../lib/log";
import { lookOsLanguage } from "../lib/notify";
import { shared } from "../lib/store";
import { closeFiles } from "../lib/stop";
import { running } from "../lib/version";
import { AppModule } from "./app.module";
import { ErrorFilter } from "./error.filter";
import { googleReturn } from "./google";
import { deleteAll } from "./delete-all";
import { virtualAnswer } from "./virtual";

// What Nest itself has to say goes into the log too.
class Told extends ConsoleLogger {
  protected printMessages(messages: unknown[], ...rest: [string?, LogLevel?, ("stdout" | "stderr")?, unknown?]) {
    warn("nest", ...messages, ...(rest[3] ? [rest[3]] : []));
    super.printMessages(messages, ...rest);
  }
}

async function main() {
  keepLog(closeFiles);
  log(`starts: node ${process.versions.node}, ${os.type()} ${os.release()} ${os.arch()}, port ${process.env.PORT}, pid ${process.pid}, account ${os.userInfo().username}, folder ${process.cwd()}, PC on for ${Math.round(os.uptime() / 60)} min`);
  void running.then((v) => log(`version ${v?.number ?? "not known"} (${v?.head.slice(0, 7) ?? "no repository"})`));
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: new Told({ logLevels: ["error", "warn"] }) });
  app.useWebSocketAdapter(new WsAdapter(app));
  app.disable("x-powered-by");
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Files of a phone, with a pass of their own that no website can know.
    if (takePhoneSend(req, res) || takePhoneIp(req, res)) return;
    // Another website can send a form here, but not JSON.
    const json = req.method === "GET" || req.method === "HEAD" || (req.headers["content-type"] ?? "").startsWith("application/json");
    if (!isOwn(req) || !json) return void res.status(403).json({ error: "이 대시보드의 화면에서만 사용 가능" });
    const here = isHere(req);
    if (!here && !isOpen()) return void res.status(403).json({ error: "대시보드가 켜진 PC에서만 사용 가능" });
    if (req.method === "GET" && req.path.startsWith("/api/jobs/download/")) {
      const file = takePhoneDownload(req.path, req.socket);
      if (file) {
        res.setHeader("cache-control", "no-store");
        nameIt(res, file.name, file.size); // the phone itself shows how far it is
        return void pipeline(file.from, res).catch(() => res.destroy());
      }
    }
    const api = req.path.toLowerCase().replace(/\/+$/, "");
    // Coming back from Kakao the browser leaves the cookie out; that has a secret of its own in the address.
    // MCP has a key of its own instead of the cookie: mcp.controller.ts looks at it.
    let by = "";
    const free = api === "/api/mcp" || api === "/api/login" || api === "/api/signup" || (req.method === "POST" && api === "/api/phones/pair") || (here && req.method === "GET" && api === "/api/notify/kakao");
    if (api.startsWith("/api") && !free) {
      const who = member(req);
      if (!who) return void res.status(401).json({ error: "로그인 필요" });
      if (!atLeast(who, needs(req.method, api))) return void res.status(403).json({ error: "권한 없음" });
      if (api.startsWith("/api/ship/") && who.id && !/^\/api\/ship\/(copy|move|stop|there|state\/[\w-]+)$/.test(api)) return void res.status(403).json({ error: "권한 없음" });
      if (api.startsWith("/api/drills/box/") && who.id) return void res.status(403).json({ error: "권한 없음" });
      if (listPages(req, res, who)) return;
      by = who.name;
    }
    if (!here) {
      // Google and Kakao come back to the address of the PC itself.
      if (api.endsWith("/connect")) return void res.status(403).json({ error: "구글과 카카오 연결은 대시보드가 켜진 PC의 http://localhost 주소에서만 가능" });
    }
    if (req.path.startsWith("/api/")) res.setHeader("cache-control", "no-store");
    as(by, next);
  });
  app.use((req: Request, res: Response, next: NextFunction) => (isHere(req) ? void googleReturn(req, res, next) : next()));
  app.useBodyParser("json", { limit: "4mb" }); // the names of thousands of files, see retention.ts
  app.use((req: Request, res: Response, next: NextFunction) => void deleteAll(req, res, next));
  app.use((req: Request, res: Response, next: NextFunction) => void virtualAnswer(req, res, next)); // before all addresses of what is real
  app.useStaticAssets(path.join(process.cwd(), "dist", "web"));
  app.useGlobalFilters(new ErrorFilter());
  const port = Number(process.env.PORT);
  const server = app.getHttpServer() as Server;
  server.requestTimeout = 0; // a large file of a phone takes longer than the five minutes of Node, see relay-send.ts
  const listen = (open: boolean) =>
    new Promise<void>((done, no) => {
      server.once("error", no).listen(port, open ? "0.0.0.0" : "127.0.0.1", () => {
        server.off("error", no);
        done();
      });
    });
  // Without waiting for the open connections: the one that asks for this is one of them.
  await lookOsLanguage();
  let open = await loadLogin();
  shared.reach = async (next) => {
    if (next === open) return;
    server.close();
    try {
      await listen(next);
      open = next;
    } catch (e) {
      await listen(open);
      throw new Error(`포트 ${port}을 열지 못함. (${(e as NodeJS.ErrnoException).code})`);
    }
  };
  await app.init();
  await listen(open);
  startRelay(runNow);
  startDoor();
  void settlePuts();
  console.log(`백업 대시보드: http://localhost:${port}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
