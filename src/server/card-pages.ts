import { listMessages } from "../lib/list-parts";
import type { Rest, Ahead, Part, Whole } from "../lib/news";
import { PAGE } from "../lib/pages";
import type { JobView } from "../lib/types";

// Keep the index used by search, schedules, activity and actions on all cards.
// Settings, test results and per-file details are for the open pages only.
function index(job: JobView) {
  const { id, pc, type, name, enabled, draft, wrong, status, next, time, days, weekdays, lastSuccess, size, durationMs, rooms, called, dest, drive, more, tempDir, copying, drill, drilled, drillHome, drillNext, drillSkipTested, drillWay, drillDocker, drillKept, drillFolder, drilling } = job;
  const running = status === "running" || status === "queued" ? {
    progress: job.progress, during: job.during, detail: job.detail, cancel: job.cancel, laps: job.laps, trying: job.trying,
    method: job.method, gone: job.gone, configFile: job.configFile, latest: job.latest, chain: job.chain, service: job.service, via: job.via, extras: job.extras,
  } : undefined;
  const log = job.log.map(({ at, ok, cancelled, message, size, durationMs, gone }) => ({ at, ok, cancelled, message, size, durationMs, gone }));
  return { ...running, id, pc, type, name, enabled, draft, wrong, status, next, time, days, weekdays, lastSuccess, size, durationMs, rooms, called, dest, drive, more, tempDir, copying, drill, drilled, drillHome, drillNext, drillSkipTested, drillWay, drillDocker, drillKept, drillFolder, drilling, log, copies: (job as JobView & { copies?: number }).copies, indexOnly: true };
}

export class CardPages {
  private ids: Set<string> | null = new Set();

  select(text: string, board: () => Whole, send: (text: string) => void) {
    let ids: unknown;
    try { ids = JSON.parse(text)?.cards; } catch { return; }
    if (ids !== null && (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))) return;
    const before = this.ids;
    this.ids = ids === null ? null : new Set(ids);
    if (!before || this.ids?.size === 0) return;
    const added = board().jobs?.filter(({ id }) => !before.has(id) && (!this.ids || this.ids.has(id))) ?? [];
    for (let i = 0; i < added.length; i += PAGE) for (const text of listMessages({ cards: added.slice(i, i + PAGE), ...(i + PAGE < added.length && { more: true }) })) send(text);
  }

  project(message: Whole | Part | Rest | Ahead) {
    const ids = this.ids;
    if (!ids) return message;
    const item = (job: JobView) => ids.has(job.id) ? job : index(job);
    if ("ahead" in message) return { ahead: Object.fromEntries(Object.entries(message.ahead).map(([pc, list]) => [pc, list.map(item)])) };
    if ("rest" in message) return { ...message, rest: { ...message.rest, jobs: message.rest.jobs?.map(item) } };
    if (!message.jobs) return message;
    if ("part" in message) return { ...message, jobs: Object.fromEntries(Object.entries(message.jobs).map(([pc, bit]) => [pc, { ...bit, set: bit.set.map(item) }])) };
    return { ...message, jobs: message.jobs.map(item) };
  }
}
