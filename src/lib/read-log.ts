import type { Page } from "./pages";
import type { LogEntry } from "./types";

// Only an older peer without the paged route needs a whole log.
export async function readLog(id: string, get: (url: string) => Promise<unknown>) {
  const path = `/api/jobs/${id}/log`, log = new Map<string, LogEntry>();
  let after = "";
  for (;;) {
    let page: Page<LogEntry & { id: string }>;
    try {
      page = await get(path + "/page" + (after ? "?after=" + encodeURIComponent(after) : "")) as typeof page;
    } catch (e) {
      if (after || !/^Cannot GET /.test((e as Error).message)) throw e;
      return (await get(path) as { log: LogEntry[] }).log;
    }
    for (const row of page.items) log.set(row.id, row);
    if (!page.next) return [...log.values()];
    if (after === page.next) throw new Error("다음 목록의 위치가 올바르지 않음");
    after = page.next;
  }
}
