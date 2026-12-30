import { nextDrill } from "../lib/schedule";
import * as z from "zod";
import { HIGHEST, MOST, START } from "../lib/limits";
import { containers, findServers } from "../lib/find";
import { testPath } from "../lib/folder";
import { testHealth, testService } from "../lib/gitea";
import { testAddress } from "../lib/perforce";
import { FIRST_EXTRAS, type Held, HELD, isAway, isBuilder, isHeld, viaOf } from "../lib/held";
import { testHeld } from "../lib/test-held";
import { free, starts } from "../lib/filename";
import { drivesOf, placesOf } from "../lib/places";
import { placeForm } from "../lib/validate";
import { folderName, givenName, needsTemp } from "../lib/steps";
import { read, update } from "../lib/store";
import type { Found, Job, JobType, PathUse } from "../lib/types";
import { JobsController } from "./jobs.controller";

// Settings over MCP: what somebody asks for in words becomes the same form that the page sends, and is checked in the same way.
// Secrets never come this way. A cloud is taken over from a backup that is connected already. Programs and services are only those found on this PC. On another computer, reached over SSH, it is a container that is there, or what was installed there under its usual name.
const jobs = new JobsController();

export const KINDS = ["folder", "perforce", "gitea", "svn", ...(Object.keys(HELD) as Held[])] as const;
const SSH = {
  ssh: z.string().max(200).optional().describe("Databases (not sqlite), jenkins, teamcity and docker only, when it is on another computer: account@server, as the person gave it. Never guess it. Signing in works with a key only. Empty: on this PC again"),
  sshPort: z.number().int().min(1).max(MOST.port).optional().describe("With ssh, when it is not 22"),
  sshKeyFile: z.string().optional().describe("With ssh: full path on this PC of the key file, never what is in it. Leave it out for the usual key of the account that the dashboard runs as"),
};
export const WHERE = z.object(SSH);
export const SETTINGS = z.object({
  name: z.string().max(80).optional(),
  fileName: z.string().max(60).optional().describe("What the backup files are called; the date is put behind it. No two backups may share one. Leave it out for a name of its own such as perforce, perforce-02 or the name of the folder"),
  source: z.string().optional().describe("Full path of the folder to back up. For perforce, gitea and svn it is found by itself"),
  server: z.string().optional().describe("Which server, by its title in find_servers, when there are several"),
  saveTo: z.string().optional().describe("Full path of the folder to save to: on another disk than the source if possible, not inside it, and not used by another backup"),
  cloudOf: z.string().optional().describe("Save to the cloud that this other backup (name or id) is already connected to, instead of saveTo"),
  cloudFolder: z.string().optional().describe("With cloudOf: the address of another Google Drive folder, or another folder in the bucket"),
  tempDir: z.string().optional().describe("Full path of a folder with room for one whole backup, used only while it runs: everything that is packed is made there first. Without one the program uses a folder of its own"),
  method: z.enum(["copy", "zip", "checkpoint", "hotcopy", "dump"]).optional().describe("What the backup files look like. Leave it out for the recommended one. folder: zip, copy. perforce: checkpoint, copy, zip. gitea: dump, copy, zip. svn: dump, hotcopy (faster for big repositories)"),
  keep: z.number().int().min(1).max(HIGHEST.keep).optional().describe("How many backups to keep. With fewer than now the next backup deletes the oldest ones: ask first"),
  time: z.string().optional().describe("HH:MM, 24 hours"),
  weekdays: z.array(z.number().int().min(0).max(6)).optional().describe("0 is Sunday. Instead of everyDays"),
  everyDays: z.number().int().min(1).max(MOST.days).optional(),
  restoreTest: z.object({
    skipTested: z.boolean().optional().describe("Skip files that already passed a restore test. Defaults to true."),
    enabled: z.boolean().optional(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    everyDays: z.number().int().min(1).max(MOST.drillDays).optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).optional(),
    dir: z.string().optional(),
  }).strict().optional().describe("Automatic restore test, local HH:MM, everyDays or weekdays (Sunday 0). Set enabled to true to turn on."),
  afterFailure: z.enum(["retry", "wait"]).optional().describe("What happens when a backup failed, or was missed because the PC was off. retry: again after retryMinutes until it works, and a missed one as soon as the PC is on. wait: not before the next set time"),
  retryMinutes: z.number().int().min(1).max(MOST.retryMinutes).optional(),
  skip: z.array(z.string()).optional().describe("folder only: names of folders to leave out"),
  alsoFolders: z.array(z.string()).optional().describe("gitea with copy or zip only: full paths of all folders outside of its own that it uses, such as the repositories. test_backup names one that is missing"),
  updateFirst: z.boolean().optional().describe("folder only: bring the Git and SVN working copies in it up to date before each backup. Copies with work that was not pushed or committed are left alone. Off unless the person wants it"),
  container: z.string().max(128).optional().describe("Databases, jenkins, teamcity and docker only: the name of the container, one of those that find_servers told of. With ssh: one that is there; leave it out when it was installed there without Docker"),
  ...SSH,
  remoteFolder: z.string().max(500).optional().describe("With ssh, jenkins, teamcity and cassandra only: full path of its home or data folder there, when it is not the usual one"),
  include: z.array(z.enum(["image", "builds", "workspace", "caches", "logs", "artifacts"])).optional().describe("What goes along. docker: image (the image and what was changed outside of volumes). jenkins: builds (logs and results, big), workspace, caches. teamcity: logs and artifacts (what builds made), both can be big. Everything else always does"),
  deleted: z.enum(["trash", "delete", "keep"]).optional().describe("Only for older backups that follow the original (sync): what happens to files that were deleted from the source"),
  deletedDays: z.number().int().min(1).max(MOST.goneDays).optional(),
});
type Wanted = z.infer<typeof SETTINGS>;

// The settings as the page would send them again unchanged. Secrets stay out: the saved ones are kept.
function formOf(job: Job): Record<string, unknown> {
  return {
    name: job.name, source: job.source, address: job.address, program: job.program, method: job.method ?? (job.type === "folder" && job.draft ? "zip" : undefined), service: job.service, configFile: job.configFile, healthUrl: job.healthUrl, prefix: job.prefix, tempDir: job.tempDir,
    keep: job.keep || 3, repeat: job.weekdays || !job.days ? "weekdays" : "days", weekdays: job.weekdays ?? [3, 6], days: job.days || undefined, time: job.time ?? "21:30", retryMinutes: job.retryMinutes || 30, miss: job.wait ? "wait" : "retry",
    skip: job.skip?.join(", "), also: job.also?.join("\n"), latest: job.latest ? "yes" : "no", gone: job.gone ?? "trash", goneDays: job.goneDays || 30,
    ...placeForm(job),
    user: job.user, dbPort: job.dbPort, instance: job.instance, tools: job.tools, extras: job.extras ?? (isHeld(job.type) ? FIRST_EXTRAS[job.type] : undefined),
    via: job.via, container: job.container, host: job.host, port: job.port, keyFile: job.keyFile, remotePath: job.remotePath,
  };
}

function pick(found: Found[], type: JobType, server?: string) {
  const one = server ? found.find((f) => f.title === server) : found.length === 1 ? found[0] : undefined;
  if (one) return one;
  if (found.length) throw new Error(`There are several here. Set "server" to one of: ${found.map((f) => `"${f.title}"`).join(", ")}`);
  throw new Error(`No ${type} server was found on this PC. The person has to add it on the page of the dashboard and fill in the fields there.${isHeld(type) ? " If it is on another computer, ask for its SSH address and set ssh." : ""}`);
}

const HOME: Partial<Record<JobType, [inside: string, installed: string]>> = { jenkins: ["/var/jenkins_home", "/var/lib/jenkins"], teamcity: ["/data/teamcity_server/datadir", "/home/teamcity/.BuildServer"] };

// What runs on another computer. What is known of one computer or container says nothing about another.
async function overSsh(job: Job, host: string, w: Wanted) {
  const moved = viaOf(job) !== "ssh" || job.host !== host;
  const where = { via: "ssh", host, port: w.sshPort ?? (moved ? "" : job.port), keyFile: w.sshKeyFile ?? (moved ? "" : job.keyFile) };
  const container = w.container ?? (moved ? "" : job.container ?? "");
  if (w.container && !(await containers({ ...where, type: job.type })).some((c) => c.value === w.container)) throw new Error(`There is no container called "${w.container}" on ${host}. Look at find_servers with ssh.`);
  const other = moved || container !== (job.container ?? "");
  return { ...where, container, source: "", remotePath: w.remoteFolder ?? (other || !job.remotePath ? HOME[job.type]?.[container ? 0 : 1] ?? "" : job.remotePath), ...(other && { service: "", tools: "", instance: "", dbPort: "" }) };
}

async function merge(job: Job, w: Wanted) {
  const form = formOf(job);
  const server = job.type === "perforce" || job.type === "gitea" || job.type === "svn";
  if (server && (w.server || !job.source)) for (const [key, value] of Object.entries(pick(await findServers(job.type), job.type, w.server).values)) if (value) form[key] = value;
  for (const key of ["name", "source", "tempDir", "method", "keep", "time", "retryMinutes"] as const) if (w[key] !== undefined) form[key] = w[key];
  const host = w.ssh !== undefined ? w.ssh.trim() : isHeld(job.type) && viaOf(job) === "ssh" && !w.server ? job.host : "";
  if ((w.ssh || w.sshPort || w.sshKeyFile || w.remoteFolder) && (!isHeld(job.type) || job.type === "sqlite" || !host)) throw new Error(host ? "Only databases other than sqlite, jenkins, teamcity and docker can be on another computer here." : "Set ssh too: account@server.");
  if (host) Object.assign(form, await overSsh(job, host, w));
  else if (isHeld(job.type) && job.type !== "sqlite" && (w.server || w.container || job.draft || (w.ssh !== undefined && viaOf(job) === "ssh"))) {
    const all = await findServers(job.type);
    const one = w.container ? all.find((f) => f.values.container === w.container) : pick(all, job.type, w.server);
    if (!one) throw new Error(`There is no container called "${w.container}" for this kind on this PC. Look at find_servers.`);
    for (const [key, value] of Object.entries(one.values)) if (value) form[key] = value;
    if (form.via === "docker" && isBuilder(job.type)) Object.assign(form, { source: "", service: "", remotePath: job.remotePath || (job.type === "jenkins" ? "/var/jenkins_home" : "/data/teamcity_server/datadir") });
  }
  if (w.include) form.extras = w.include;
  if (w.fileName) form.prefix = w.fileName;
  else if (job.type === "folder" && w.source && !job.source && givenName(job.prefix) && folderName(w.source)) form.prefix = free(folderName(w.source), [...starts((await read()).jobs.filter((j) => j.id !== job.id)).values()]);
  if (w.skip) form.skip = w.skip.join(", ");
  if (w.alsoFolders) form.also = w.alsoFolders.join("\n");
  if (w.updateFirst !== undefined) form.latest = w.updateFirst ? "yes" : "no";
  if (w.deleted) form.gone = w.deleted;
  if (w.deletedDays) form.goneDays = w.deletedDays;
  if (w.afterFailure) form.miss = w.afterFailure;
  const test = w.restoreTest;
  if (test?.enabled === false) form.drill = "no";
  else if (test) {
    if (form.method === "sync" || (!job.drill && !test.enabled)) throw new Error("자동 복원 테스트 꺼짐");
    if (test.weekdays && test.everyDays) throw new Error("복원 테스트 주기 필요");
    const weekdays = test.everyDays ? undefined : test.weekdays ?? job.drill?.weekdays;
    Object.assign(form, {
      drill: "yes", drillSkipTested: test.skipTested, drillDir: test.dir ?? job.drill?.dir ?? job.drillDir, drillDays: test.everyDays ?? job.drill?.days ?? START.drillDays,
      drillTime: test.time ?? job.drill?.time ?? START.drillTime, drillRepeat: weekdays ? "weekdays" : "days", drillWeekdays: weekdays,
    });
  }
  if (w.weekdays) Object.assign(form, { repeat: "weekdays", weekdays: w.weekdays });
  else if (w.everyDays) Object.assign(form, { repeat: "days", days: w.everyDays });
  if (w.saveTo || w.cloudOf || w.cloudFolder) form.share = "no"; // a place of its own
  if (w.saveTo) Object.assign(form, { storage: "folder", dest: w.saveTo });
  else if (w.cloudOf) {
    const { jobs: all } = await read();
    const alike = (s: string) => s.trim().normalize("NFC").toLowerCase();
    const lender = all.find((j) => j.id === w.cloudOf) ?? all.find((j) => alike(j.name) === alike(w.cloudOf!));
    if (!lender?.drive) throw new Error(`"${w.cloudOf}" does not save to a cloud. Look at list_backups and get_backup.`);
    const { storage, upload, splitGb, clientId, driveFolder, s3Region, s3Bucket, s3Prefix, s3AccessKey } = formOf(lender);
    Object.assign(form, { storage, clientId, driveFolder, s3Region, s3Bucket, s3Prefix, s3AccessKey, splitGb, upload: job.type === "folder" && (form.method ?? "copy") === "copy" ? "files" : upload === "files" ? "whole" : upload });
  }
  if (w.cloudFolder) form[form.storage === "drive" ? "driveFolder" : "s3Prefix"] = w.cloudFolder;
  return form;
}

// How it stands after saving: what is still empty, and whether what is there is right.
export function restoreTest({ drill, drillDir }: Job, next?: number | null) {
  return drill ? { enabled: true, skipTested: drill.skipTested !== false, dir: drill.dir, time: drill.time ?? null, ...(drill.weekdays ? { weekdays: drill.weekdays } : { everyDays: drill.days }), next: next ? new Date(next).toISOString() : null } : { enabled: false, dir: drillDir };
}

async function report(id: string) {
  const { jobs, state } = await read();
  const job = jobs.find((j) => j.id === id)!;
  const empty = [
    !job.source && !isAway(job) && "source",
    job.type === "docker" && !job.container && "container",
    !job.dest && !job.drive && "saveTo or cloudOf",
    needsTemp(job) && !job.tempDir && "tempDir",
    (job.type === "perforce" || job.type === "gitea") && !job.service && "service (on the page)",
    job.type === "svn" && !job.service && "service, so that SVN is stopped for the backup (on the page; not needed when there is no SVN server, only the folder)",
    job.type === "perforce" && !job.address && "address (on the page)",
    job.type === "gitea" && !job.configFile && "configuration file (on the page)",
    job.type === "gitea" && !job.healthUrl && "health address (on the page)",
  ].filter(Boolean);
  const checks: Record<string, string> = {};
  const look = async (what: string, value: string | undefined, test: () => Promise<string>) => { if (value) checks[what] = await test().catch((e: Error) => `WRONG: ${e.message}`); };
  if (isHeld(job.type)) await look("server", job.draft ? "" : "yes", () => testHeld(job));
  else await look("source", job.source, () => testPath(job.source, job.type as PathUse));
  for (const { dest } of placesOf(job)) await look(dest === job.dest ? "saveTo" : dest, dest, () => testPath(dest, "save"));
  await look("tempDir", needsTemp(job) ? job.tempDir : "", () => testPath(job.tempDir, "save"));
  await look("service", job.service, () => testService(job.service));
  await look("address", job.address, () => testAddress(job.address));
  await look("health", job.healthUrl, () => testHealth(job.healthUrl));
  const cloud = drivesOf([job]).some((drive) => !(drive.s3 ? drive.s3.secretKey : drive.refreshToken)) ? "The cloud is not connected. The person has to connect it on the page." : undefined;
  return {
    id, name: job.name, ready: !job.draft && !cloud, ...(empty.length && { stillEmpty: empty }), ...(cloud && { cloud }), checks,
    settings: { ...(job.prefix && { fileName: job.prefix }), source: job.source, ...(isHeld(job.type) && viaOf(job) === "ssh" && { ssh: job.host, sshPort: job.port, sshKeyFile: job.keyFile, container: job.container, remoteFolder: job.remotePath }), savesTo: placesOf(job).map((p) => p.drive?.folder ?? p.dest).join(", "), method: job.method, keep: job.keep, time: job.time, ...(job.weekdays ? { weekdays: job.weekdays } : { everyDays: job.days }), restoreTest: restoreTest(job, nextDrill(job, state[id])), automatic: job.enabled },
    next: job.draft ? "Fill in what is still empty with change_backup." : "Suggest test_backup. It stops nothing and saves nothing.",
  };
}

export async function addBackup(kind: JobType, wanted: Wanted) {
  const { id } = await jobs.add({ type: kind });
  try {
    await jobs.change(id, await merge((await read()).jobs.find((j) => j.id === id)!, wanted));
  } catch (e) {
    await update((d) => { d.jobs = d.jobs.filter((j) => j.id !== id); }); // nothing half made stays behind
    throw e;
  }
  return report(id);
}

export async function changeBackup(id: string, wanted: Wanted) {
  await jobs.change(id, await merge((await read()).jobs.find((j) => j.id === id)!, wanted));
  return report(id);
}
