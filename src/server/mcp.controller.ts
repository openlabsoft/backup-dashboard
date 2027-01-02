import { pageInOrder } from "../lib/pages";
import { warn } from "../lib/log";
import { All, Controller, Req, Res } from "@nestjs/common";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import type { Request, Response } from "express";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import * as z from "zod";
import { list } from "../lib/job-list";
import { keyOf } from "../lib/login";
import { as } from "../lib/actor";
import { noticeLanguage } from "../lib/notify";
import { speaker } from "../lib/notify-words";
import { placesOf } from "../lib/places";
import { cloudName, offOf, stepEntry, steps } from "../lib/steps";
import { read, readHistory } from "../lib/store";
import type { JobView, LogEntry, Trial } from "../lib/types";
import { browse, findServers, findThere } from "../lib/find";
import { folder } from "../lib/validate";
import { JobsController } from "./jobs.controller";
import { addVirtual, forOwner, mayVirtual } from "./virtual-mcp";
import { addBackup, changeBackup, restoreTest, KINDS, SETTINGS, WHERE } from "./mcp-settings";

// The dashboard for programs such as Claude and Codex, over MCP. They can look, set up, start, try and cancel backups, as far as their key goes.
// Secrets, members and deleting stay with the page.
const jobs = new JobsController();
const which = z.object({ backup: z.string().describe("Name or id of the backup, as in list_backups") });
const LOOKS = { readOnlyHint: true, openWorldHint: false };

async function find(wanted: string): Promise<JobView> {
  const all = await list();
  const byId = all.find((j) => j.id === wanted);
  if (byId) return byId;
  const named = all.filter((j) => j.name.normalize("NFC").toLowerCase() === wanted.trim().normalize("NFC").toLowerCase());
  if (named.length === 1) return named[0];
  throw new Error(named.length ? `More than one backup is called "${wanted}". Use the id.` : `There is no backup called "${wanted}". Look at list_backups.`);
}

type Say = (text: string) => string;
const entry = (say: Say, e: LogEntry) => ({ at: e.at, result: e.cancelled ? "cancelled" : e.ok ? "succeeded" : "failed", message: say(e.message), ...(e.step && { stoppedAt: say(e.step) }), bytes: e.size, durationMs: e.durationMs });
const tested = (say: Say, j: JobView, t: Trial) => {
  const { step } = stepEntry(steps(j), t.step);
  return { at: t.at, result: t.ok ? "passed" : "failed", message: say(t.message), ...(step && { stoppedAt: say(step) }) };
};
const brief = (say: Say, j: JobView) => ({
  id: j.id, name: j.name, kind: j.type, status: j.status, ...(j.detail && { detail: say(j.detail) }), automatic: j.enabled, lastSuccess: j.lastSuccess, next: j.next, kept: j.count, bytes: j.size,
  ...(j.progress && { runningStep: say(stepEntry(steps(j), j.progress.step)?.step ?? "") }), ...((j.progress || j.trying) && { testRun: j.trying }), // also while it waits for its turn
});

function build(level: "view" | "edit", virtual = false) {
  const server = new McpServer({ name: "backup-dashboard", version: "1.0.0" }, {
    instructions: "Backups of repository servers (Perforce, SVN, Gitea, Forgejo, GitLab), databases, Jenkins, Docker containers and folders on one PC. Databases stay on. If a database asks for a password, the person types it on the page: never ask for it. A real backup of any repository server, Jenkins or a container stops it for a while and starts it again, so ask the person before run_backup unless they asked for it. test_backup stops nothing and saves nothing. To set one up: find_servers or list_folders, then add_backup; it tells what is still missing. Databases, Jenkins, TeamCity and Docker can be on another computer: ask for its SSH address and set ssh. When the person did not say where to save, look at the disks with list_folders and ask. Passwords, keys and connecting a cloud belong on the page: never ask for them.",
  });
  const tool = <S extends z.ZodObject>(name: string, description: string, inputSchema: S, annotations: Record<string, boolean>, work: (input: z.infer<S>, say: Say) => Promise<unknown>) =>
    server.registerTool(name, { description, inputSchema, annotations }, (async (input: z.infer<S>) => {
      const say = await speaker(noticeLanguage((await read()).notify));
      try {
        return { content: [{ type: "text" as const, text: JSON.stringify(await work(input, say), null, 1) }] };
      } catch (e) {
        warn(`mcp ${name}:`, (e as Error).message);
        return { isError: true, content: [{ type: "text" as const, text: say((e as Error).message) }] };
      }
    }) as never);

  tool("list_backups", "Backups with their state, last success and next run. Continue with next as after.", z.object({ after: z.string().optional() }), LOOKS, async ({ after }, say) => {
    const page = pageInOrder(await list(), (j) => j.id, after);
    return { ...page, items: page.items.map((j) => brief(say, j)) };
  });
  tool("get_backup", "One backup in detail: state, where it reads and saves, its steps, the latest results and how the last test run ended (lastTest; null when there was none since the last real backup or change of settings).", which, LOOKS, async ({ backup }, say) => {
    const j = await find(backup);
    return {
      ...brief(say, j), source: j.source || j.host || j.container, saves: placesOf(j).map((p) => (p.drive ? say(cloudName(p.drive)) : p.dest)).join(", "), method: j.method, keep: j.keep, fileName: j.prefix, afterFailure: j.wait ? "wait" : "retry", retryMinutes: j.retryMinutes, stopsServer: !!offOf(j),
      ...(j.type === "folder" && { skip: j.skip ?? [], updateFirst: !!j.latest, changedOnly: { enabled: !!j.chain, ...(j.chain && { fullEveryDays: j.chain.fullDays }) } }),
      schedule: { time: j.time, everyDays: j.days, weekdays: j.weekdays }, restoreTest: restoreTest(j, j.drillNext), steps: steps(j).map((s) => ({ name: say(s.name), about: say(s.about) })), latest: j.log.map((e) => entry(say, e)),
      lastTest: j.trial && tested(say, j, j.trial),
    };
  });
  tool("get_log", "Finished runs of one backup, newest first, with the reason of every failure.", which.extend({ limit: z.number().int().min(1).max(100).default(20) }), LOOKS, async ({ backup, limit }, say) => (await readHistory((await find(backup)).id)).slice(0, limit).map((e) => entry(say, e)));
  if (level === "view") return server;
  if (virtual) addVirtual(server);

  tool("find_servers", "Perforce, Gitea or SVN servers, databases, Jenkins and Docker containers that are on this PC, with their settings. With ssh: the containers of that kind on another computer; what was installed there without Docker is not found, but can be set up.", WHERE.extend({ kind: z.enum(KINDS).exclude(["folder", "sqlite"]), after: z.string().optional() }), { ...LOOKS, openWorldHint: true }, async ({ kind, ssh, sshPort, sshKeyFile, after }) => pageInOrder(await (ssh ? findThere(kind, { host: ssh, port: sshPort, keyFile: sshKeyFile }) : findServers(kind)), (row) => JSON.stringify(row), after));
  tool("list_folders", "The folders inside a folder of this PC. Without a path: the disks. Continue with next as after.", z.object({ path: z.string().default(""), after: z.string().optional() }), LOOKS, async ({ path, after }) => {
    const { at, items, next } = await browse(path && folder(path, "폴더"), false, after);
    return { at, folders: items.map((i) => i.path), next };
  });

  const DOES = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
  tool("add_backup", "Sets up a new backup. Perforce, Gitea and SVN on this PC are found by themselves, so often only where to save is needed. Without a schedule: Wednesday and Saturday at 21:30, three kept.", SETTINGS.extend({ kind: z.enum(KINDS) }), DOES, async ({ kind, ...wanted }) => addBackup(kind, wanted));
  tool("change_backup", "Changes settings of a backup. Only what is given changes.", which.extend(SETTINGS.shape), { ...DOES, destructiveHint: true }, async ({ backup, ...wanted }) => changeBackup((await find(backup)).id, wanted));
  tool("test_backup", "Goes through the steps of a backup without stopping a server or saving anything. It goes on after this answer: when testRun is gone from get_backup, lastTest there tells how it went.", which, DOES, async ({ backup }) => {
    const j = await find(backup);
    await jobs.try(j.id);
    return { started: "test run", backup: j.name };
  });
  tool("run_backup", "Starts a real backup now. A server is stopped for part of it and started again, and the oldest backup may be replaced.", which, { ...DOES, destructiveHint: true }, async ({ backup }) => {
    const j = await find(backup);
    await jobs.run(j.id);
    return { started: "backup", backup: j.name };
  });
  tool("cancel_backup", "Cancels the running or waiting backup. A stopped server is started again.", which, { ...DOES, destructiveHint: true }, async ({ backup }) => {
    const j = await find(backup);
    await jobs.cancel(j.id);
    return { cancelling: j.name };
  });
  tool("set_automatic", "Switches the scheduled backups of one entry on or off.", which.extend({ on: z.boolean() }), { ...DOES, idempotentHint: true }, async ({ backup, on }) => {
    const j = await find(backup);
    await jobs.change(j.id, { enabled: on });
    return { backup: j.name, automatic: on, ...(on && j.draft && { note: "Some settings are still empty. It starts once they are filled in." }) };
  });
  return server;
}

const handlers = { view: createMcpHandler(() => build("view")), edit: createMcpHandler(async () => build("edit", await mayVirtual())) };

@Controller("api/mcp")
export class McpController {
  @All()
  async serve(@Req() req: Request, @Res() res: Response) {
    const key = keyOf(req);
    if (!key) return void res.status(401).json({ error: "MCP API 키가 맞지 않음. 대시보드 설정의 MCP에서 새로 만들기 가능" });
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (name !== "authorization" && name !== "cookie" && name !== "content-length" && typeof value === "string") headers.set(name, value);
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    const answer = await forOwner(key.admin, () => as(key.by, () => handlers[key.level].fetch(new globalThis.Request(`http://localhost${req.originalUrl}`, { method: req.method, headers, signal: gone.signal, ...(req.method === "POST" && { body: JSON.stringify(req.body) }) }))));
    res.status(answer.status);
    answer.headers.forEach((value, name) => res.setHeader(name, value));
    if (!answer.body) return void res.end();
    Readable.fromWeb(answer.body as ReadableStream).on("error", () => res.end()).pipe(res);
  }
}
