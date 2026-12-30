import type { McpServer } from "@modelcontextprotocol/server";
import { AsyncLocalStorage } from "node:async_hooks";
import type { WebSocket } from "ws";
import * as z from "zod";
import { noticeLanguage } from "../lib/notify";
import { speaker } from "../lib/notify-words";
import { read } from "../lib/store";

// Developer mode over MCP. What is only drawn lives in a page that is open, see components/pretend-mcp.ts: this only hands an order on to that page and its answer back.
// Nothing of it is kept, written down or logged here, and there is no way from here to a real backup, or to switching developer mode on.
const WAIT = 8000; // ms for a page to answer
const MOST = 2_000_000; // letters of an answer
type Page = { socket: WebSocket; owner: () => string | undefined; ready: boolean; used: number };
type Answer = { result?: Record<string, unknown>; error?: string };
const pages = new Set<Page>();
const waits = new Map<number, { page: Page; done: (a: Answer) => void }>();
let orders = 0;

// A page that is open. owner: the administrator who is signed in there, looked at anew each time. The page itself says when developer mode is on there, and when somebody looks at it.
export function attend(socket: WebSocket, owner: Page["owner"]) {
  const page: Page = { socket, owner, ready: false, used: 0 };
  pages.add(page);
  socket.on("message", (data) => {
    const text = String(data);
    if (text.length > MOST) return;
    let news: { ready?: unknown; seen?: unknown; id?: unknown } & Answer;
    try { news = (JSON.parse(text) as { virtual: typeof news }).virtual ?? {}; } catch { return; }
    if (typeof news.ready === "boolean") { page.ready = news.ready; if (news.seen === true) page.used = Date.now(); }
    const wait = typeof news.id === "number" ? waits.get(news.id) : undefined;
    if (wait?.page === page) wait.done(news);
  });
  socket.on("close", () => {
    pages.delete(page);
    for (const { page: its, done } of waits.values()) if (its === page) done({ error: "화면이 닫혀서 답을 받지 못함" });
  });
}

// Whose key it is, while a request is answered: only that of an administrator, who alone has developer mode.
const asking = new AsyncLocalStorage<string | undefined>();
export const forOwner = <T>(admin: string | undefined, work: () => T): T => asking.run(admin, work);
export const mayVirtual = async () => !!asking.getStore() && !!(await read()).dev;

async function order(what: string, input: object): Promise<Record<string, unknown>> {
  const owner = asking.getStore();
  if (!owner || !(await read()).dev) throw new Error("개발 모드가 꺼져 있음. 켜는 곳은 대시보드 설정");
  const [page] = [...pages].filter((p) => p.ready && p.owner() === owner).sort((a, b) => b.used - a.used);
  if (!page) throw new Error("개발 모드가 보이는 열린 화면 없음. 브라우저에서 이 관리자로 대시보드를 열어 두어야 함");
  const id = ++orders;
  const { result, error } = await new Promise<Answer>((done) => {
    const timer = setTimeout(() => done({ error: "화면이 답하지 않음" }), WAIT);
    waits.set(id, { page, done: (a) => { clearTimeout(timer); done(a); } });
    page.socket.send(JSON.stringify({ virtual: { id, what, input } }));
  }).finally(() => waits.delete(id));
  if (!result) throw new Error(error || "처리 실패");
  return result;
}

const SAYS = new Set(["detail", "message", "stoppedAt", "runningStep", "reason"]);
const inWords = (say: (text: string) => string, value: unknown): unknown =>
  Array.isArray(value) ? value.map((one) => inWords(say, one))
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, SAYS.has(key) && typeof one === "string" ? say(one) : inWords(say, one)]))
      : value;

const ENDS = z.enum(["mixed", "ok", "failed"]);
const which = z.string().max(200).describe("Name or id of a virtual backup, as in virtual_results. Never one from list_backups");

export function addVirtual(server: McpServer) {
  const tool = <S extends z.ZodObject>(what: string, about: string, inputSchema: S, readOnlyHint = false) =>
    server.registerTool(`virtual_${what}`, { description: `Developer mode, only drawn on the open page, nothing real: ${about}`, inputSchema, annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false } }, (async (input: z.infer<S>) => {
      const say = await speaker(noticeLanguage((await read()).notify));
      try {
        return { content: [{ type: "text" as const, text: JSON.stringify({ virtual: true, note: say("가상 자료. 실제 백업 아님"), ...inWords(say, await order(what, input)) as object }, null, 1) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text" as const, text: `${say("가상 자료. 실제 백업 아님")}: ${say((e as Error).message)}` }] };
      }
    }) as never);
  tool("make", "makes a situation with virtual PCs, five backups on each, their history, files, disks and clouds. Whatever virtual there was on the page is replaced. The dashboard has to be open in a browser, signed in as the administrator whose key this is.", z.object({
    pcs: z.number().int().min(1).max(10).default(3), runs: z.number().int().min(10).max(365).default(30).describe("Backups each one has made so far, one a day"), files: z.number().int().min(1).max(100).default(30).describe("Backup files kept by each"),
    problems: z.array(z.enum(["low_space", "cloud_disconnected", "old_version", "overdue"])).default([]), drills: z.boolean().default(true).describe("With a history of restore tests"), results: ENDS.default("mixed").describe("How backups and restore tests end, also those started later"),
  }));
  tool("run_backup", "starts one virtual backup, or all of them. They go on after this answer, some seconds for each step and one at a time on each PC: virtual_results tells how they ended.", z.object({ backup: which.optional().describe("Without it: all"), results: ENDS.optional().describe("How backups and restore tests end from now on") }));
  tool("drill", "starts or stops a virtual restore test of one backup. It takes about ten seconds: virtual_results tells how it ended.", z.object({ backup: which, action: z.enum(["start", "stop"]).default("start") }));
  tool("results", "how the virtual PCs, disks, backups and restore tests are, and why backups failed. With backup: its latest runs and restore tests.", z.object({ backup: which.optional(), limit: z.number().int().min(1).max(100).default(20).describe("Runs of the one backup, newest first") }), true);
  tool("clear", "takes everything virtual off the page. Real backups are not touched.", z.object({}));
}
