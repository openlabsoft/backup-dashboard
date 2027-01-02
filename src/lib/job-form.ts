import { FIRST_EXTRAS, isHeld } from "./held";
import { START } from "./limits";
import type { Job } from "./types";
import { placeForm } from "./validate";

// The settings as the page would send them again unchanged. Secrets stay out: the saved ones are kept.
export function formOf(job: Job): Record<string, unknown> {
  return {
    name: job.name, source: job.source, address: job.address, program: job.program, method: job.method ?? (job.type === "folder" && job.draft ? "zip" : undefined), service: job.service, configFile: job.configFile, healthUrl: job.healthUrl, prefix: job.prefix, tempDir: job.tempDir,
    keep: job.keep || 3, repeat: job.weekdays || !job.days ? "weekdays" : "days", weekdays: job.weekdays ?? [3, 6], days: job.days || undefined, time: job.time ?? "21:30", retryMinutes: job.retryMinutes || 30, miss: job.wait ? "wait" : "retry",
    skip: job.skip?.join(", "), also: job.also?.join("\n"), latest: job.latest ? "yes" : "no", chain: job.chain ? "yes" : "no", chainDays: job.chain?.fullDays ?? START.chainDays, gone: job.gone ?? "trash", goneDays: job.goneDays || 30,
    ...placeForm(job),
    user: job.user, dbPort: job.dbPort, instance: job.instance, tools: job.tools, extras: job.extras ?? (isHeld(job.type) ? FIRST_EXTRAS[job.type] : undefined),
    via: job.via, container: job.container, host: job.host, port: job.port, keyFile: job.keyFile, remotePath: job.remotePath,
  };
}
