import fs from "node:fs/promises";
import path from "node:path";
import { createGzip } from "node:zlib";
import { ask, fetchTo, greet } from "./call";
import { always } from "./cancel";
import { type Phase, zipStamp } from "./fill";
import { jenkinsLeft, viaOf } from "./held";
import { windows } from "./platform";
import { inWsl, quote } from "./docker";
import { readTar, Tar } from "./tar";
import { inBox, isFile, tarOf, winThere } from "./there";
import type { Job } from "./types";
import { readZip, zipFolder } from "./zip";

// A container is stopped for its backup, so that its files belong together; nothing else is. Docker itself hands out its folders, whatever is installed inside.
type Mount = { Type: string; Name?: string; Source: string; Destination: string; RW: boolean };
type Inside = {
  Id: string; Name: string; Image: string;
  State: { Running: boolean };
  Config: { Image: string; Env: string[] | null; Cmd: string[] | null; Entrypoint: string[] | null; User: string; WorkingDir: string; Labels: Record<string, string> | null };
  HostConfig: { AutoRemove: boolean; NetworkMode: string; Privileged: boolean; RestartPolicy: { Name: string; MaximumRetryCount: number }; PortBindings: Record<string, { HostIp: string; HostPort: string }[] | null> | null; CapAdd: string[] | null };
  Mounts: Mount[];
};
const pack = () => createGzip({ level: 1 });
const raw = { raw: true };
const no2 = (n: number) => String(n).padStart(2, "0");

export async function inspect(job: Job): Promise<{ all: Inside; text: string }> {
  const text = await ask(job, ["inspect", "--type", "container", job.container!], "컨테이너의 설정을 읽을 수 없음.", raw);
  const [all] = JSON.parse(text) as [Inside];
  if (all.HostConfig.AutoRemove) throw new Error("멈추면 지워지는 컨테이너(--rm)라서 백업 불가");
  if (all.Config.Labels?.["com.docker.swarm.service.name"]) throw new Error("도커 스웜이 관리하는 컨테이너라서 백업 불가. 멈추면 새 컨테이너로 바뀜");
  return { all, text };
}

// Parts of the computer itself that a container was let into are not its data.
const OURS = /^(\/|\/(proc|sys|dev|run|var\/run)(\/.*)?|\/etc\/(localtime|timezone|hosts|resolv\.conf)|.*docker\.sock|\\\\\.\\pipe\\.*)$/i;
const own = (m: Mount) => (m.Type === "volume" || m.Type === "bind") && !OURS.test(m.Source.replace(/^\/\//, "/"));

// Others that are on and may write to the same volume or folder: they have to be off as well.
async function sharing(job: Job, all: Inside) {
  const ids = (await ask(job, ["ps", "-q", "--no-trunc"], "", raw)).split(/\s+/).filter((id) => id && id !== all.Id), mine = all.Mounts.filter(own).map((m) => `${m.Source}/`);
  if (!ids.length || !mine.length) return [];
  const others = (JSON.parse(await ask(job, ["inspect", ...ids], "", raw)) as Inside[]).filter((o) => o.Mounts.some((m) => m.RW && own(m) && mine.some((at) => at.startsWith(`${m.Source}/`) || `${m.Source}/`.startsWith(at))));
  const gone = others.find((o) => o.HostConfig.AutoRemove || o.Config.Labels?.["com.docker.swarm.service.name"]);
  if (gone) throw new Error(`같은 볼륨에 쓰는 "${gone.Name.slice(1)}" 컨테이너는 멈추면 지워져서 백업 불가`);
  return others.map((o) => o.Name.slice(1));
}

export async function testContainer(job: Job): Promise<string> {
  const { all } = await inspect(job);
  const mounts = all.Mounts.filter(own), left = all.Mounts.length - mounts.length, others = await sharing(job, all);
  if (!mounts.length && !job.extras?.includes("image")) throw new Error("볼륨이 없는 컨테이너. 이미지를 빼면 백업할 것이 없음");
  return [`정상 (볼륨과 폴더 ${mounts.length}개${left ? `, 제외 ${left}개` : ""})`, others.length && `함께 멈출 컨테이너: ${others.join(", ")}`].filter(Boolean).join(". ");
}

export const isOn = async (job: Job) => (await inspect(job)).all.State.Running;

const parent = (at: string) => path.posix.dirname(at.replace(/\/+$/, "") || "/");

// For a file that cmd runs: every sign that means something to cmd itself is marked, so that a password with one in it stays as it is.
const forCmd = (s: string) => (/^[\w./:=@,-]+$/.test(s) ? s : `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`.replace(/[()^"<>&|!]/g, "^$&").replaceAll("%", "%%"));

// How to make it again. The container, its volumes and its folders all get new names, so that nothing is written over what is still there.
// `text` is for Linux and macOS, to be copied line by line. `cmd` does the same on Windows, from PowerShell as well, which has no "<".
type Saved = { mount: Mount; file: string; single: boolean }; // single: one file of the computer, not a folder
type Step = { args: string[]; from?: string; net?: string };
const MARK = /(-restored-\d{8}-\d{6})+$/;
function recipe(job: Job, all: Inside, image: string | undefined, files: Saved[]): { text: string; cmd?: string } {
  const q = (s: string) => (/^[\w./:=@,-]+$/.test(s) ? s : quote(s));
  const { Config: c, HostConfig: h } = all, old = all.Name.slice(1), from = image ?? c.Image;
  const mark = `-restored-${zipStamp()}`, name = `${old.replace(MARK, "")}${mark}`;
  // What was restored before loses the mark of that time, unless two of them would then be called the same.
  const full = ({ mount: m, single }: Saved) => (m.Type === "volume" ? m.Name! : (single ? m.Source.replace(/(-restored-\d{8}-\d{6})[\\/][^\\/]+$/, "$1") : m.Source.replace(/[\\/]+$/, "")).replace(/^([A-Za-z]:)$/, "$1\\data"));
  const fresh = (one: Saved) => {
    const whole = full(one), bare = whole.replace(MARK, "");
    return `${files.some((o) => full(o) !== whole && full(o).replace(MARK, "") === bare) ? whole : bare}${mark}`;
  };
  // Docker makes a folder of what is not there yet, so a single file comes back inside of one.
  const source = (m: Mount) => {
    const one = files.find(({ mount }) => mount === m);
    if (!one) return m.Type === "volume" ? m.Name : m.Source; // a part of the computer itself
    return one.single ? `${fresh(one)}${/^([A-Za-z]:)?\\/.test(m.Source) ? "\\" : "/"}${path.posix.basename(m.Destination)}` : fresh(one);
  };
  const at = (m: Mount) => ["-v", `${source(m)}:${m.Destination}${m.RW ? "" : ":ro"}`];
  const inside = (i: number) => `/restore-${no2(i + 1)}`;
  const net = h.NetworkMode && !["default", "bridge"].includes(h.NetworkMode) ? h.NetworkMode : "";
  const ports = Object.entries(h.PortBindings ?? {}).flatMap(([inside, all]) => (all ?? []).flatMap(({ HostIp, HostPort }) => ["-p", `${HostIp ? `${HostIp}:` : ""}${HostPort}:${inside}`]));
  const [entry, ...words] = c.Entrypoint ?? [];
  const set = image ? [] : [...(c.Env ?? []).flatMap((e) => ["-e", e]), ...(c.User ? ["-u", c.User] : []), ...(c.WorkingDir ? ["-w", c.WorkingDir] : []), ...(entry ? ["--entrypoint", entry] : [])];
  const run = image ? [] : [...words, ...(c.Cmd ?? [])];
  const restart = h.RestartPolicy?.Name && h.RestartPolicy.Name !== "no" ? ["--restart", h.RestartPolicy.Name + (h.RestartPolicy.MaximumRetryCount ? `:${h.RestartPolicy.MaximumRetryCount}` : "")] : [];
  const compose = c.Labels?.["com.docker.compose.project.config_files"];
  const helper = `${name}-copy`;
  const steps: Step[] = [
    ...(image ? [{ args: ["load", "-i", "image.tar.gz"] }] : []),
    ...(files.length ? [{ args: ["create", "--name", helper, ...files.flatMap((one, i) => ["-v", `${fresh(one)}:${one.single ? inside(i) : one.mount.Destination}`]), from] },
      ...files.map(({ mount, file, single }, i) => ({ args: ["cp", "-", `${helper}:${single ? inside(i) : parent(mount.Destination)}`], from: file })), { args: ["rm", helper] }] : []),
    ...(net && !["host", "none"].includes(net) && !net.startsWith("container:") ? [{ args: ["network", "create", net], net }] : []),
    { args: ["create", "--name", name, ...restart, ...(net ? ["--network", net] : []), ...(h.Privileged ? ["--privileged"] : []), ...(h.CapAdd ?? []).flatMap((one) => ["--cap-add", one]), ...ports, ...all.Mounts.filter((m) => m.Type === "volume" || m.Type === "bind").flatMap(at), ...set, from, ...run] },
    { args: ["start", name] },
  ];
  const line = ({ args, from }: Step, q: (s: string) => string) => `docker ${args.map(q).join(" ")}${from ? ` < ${from}` : ""}`;
  const text = [
    `# ${old}`,
    ...(compose ? [`# docker compose: ${compose}`] : []),
    ...steps.map((one) => line(one, q)),
    `# docker rename ${q(old)} ${q(`${old}-old`)}`,
    `# docker rename ${q(name)} ${q(old)}`, "",
  ].join("\n");
  const cmd = [
    "@echo off", "setlocal", "chcp 65001 >nul", 'pushd "%~dp0"',
    `docker container inspect ${name} >nul 2>nul && goto there`,
    ...steps.map((one) => `${one.net ? `docker network inspect ${forCmd(one.net)} >nul 2>nul || ` : ""}${line(one, forCmd)} || goto failed`),
    "echo.", `echo Restored: ${name}`, "pause", "exit /b 0",
    ":there", `echo Already restored: ${name}`, "pause", "exit /b 1",
    ":failed", `docker rm ${helper} >nul 2>nul`, "echo.", "echo Failed. The original container and its data were not changed.", "pause", "exit /b 1", "",
  ];
  // Where Docker is only inside of WSL, Windows has no such command. cmd takes no line that is longer, and none with a break in it.
  const works = (winThere(job) || (windows && !(viaOf(job) === "docker" && inWsl()))) && cmd.every((l) => l.length < 8000 && !/[\r\n]/.test(l));
  return { text, cmd: works ? cmd.join("\r\n") : undefined };
}

export type Off = (work: () => Promise<void>) => Promise<void>;
export async function fillContainer(job: Job, dir: string, id: string, phase: Phase, off: (names: string[]) => Off): Promise<void> {
  const { all, text } = await inspect(job);
  const wanted = job.extras?.includes("image"), mounts = all.Mounts.filter(own), others = await sharing(job, all);
  const image = `backup-dashboard/${all.Name.slice(1).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "container"}:${id}`;
  const files = mounts.map((mount, i) => ({ mount, file: `data-${no2(i + 1)}.tar.gz` }));
  const tars = new Map<string, Tar>();
  const tidy = () => ask(job, ["image", "rm", image], "", raw).then(() => {}, () => {}); // only its name and what is in no other image
  const work = async () => {
    await phase("dump");
    if (wanted) await ask(job, ["commit", all.Id, image], "컨테이너를 이미지로 만들지 못함.", raw);
    for (const { mount, file } of files) {
      const tar = new Tar();
      await fetchTo(job, ["cp", `${all.Id}:${mount.Destination}`, "-"], path.join(dir, file), `"${mount.Destination}" 볼륨을 복사하지 못함.`, [tar, pack()], raw);
      tars.set(file, tar);
    }
  };
  await tidy();
  try {
    const on = [...(all.State.Running ? [all.Name.slice(1)] : []), ...others]; // one that was off stays off
    await (on.length ? off(on)(work) : work());
    if (wanted) {
      await phase("fetch");
      const tar = new Tar();
      await fetchTo(job, ["save", image], path.join(dir, "image.tar.gz"), "이미지를 저장하지 못함.", [tar, pack()], raw);
      tars.set("image.tar.gz", tar);
    }
  } finally {
    await always(tidy);
  }
  await fs.writeFile(path.join(dir, "container.json"), text);
  const how = recipe(job, all, wanted ? image : undefined, files.map((one) => ({ ...one, single: tars.get(one.file)!.first !== "5" })));
  await fs.writeFile(path.join(dir, "restore.txt"), how.text);
  if (how.cmd) await fs.writeFile(path.join(dir, "restore.cmd"), how.cmd);
  await phase("verify");
  for (const [file, tar] of tars) await readTar(path.join(dir, file), tar);
}

const HOME = "연결됐지만 젠킨스 홈 폴더가 아님. config.xml이 없음";
export async function testJenkins(job: Job): Promise<string> {
  if (viaOf(job) === "local") {
    const names = await fs.readdir(job.source).catch((e: NodeJS.ErrnoException) => { throw new Error(e.code === "ENOENT" ? "폴더가 없음" : `폴더를 읽을 수 없음. (${e.code})`); });
    if (!names.includes("config.xml")) throw new Error("젠킨스 홈 폴더가 아님. config.xml이 없음");
    return "정상";
  }
  if (job.container) await inspect(job);
  await greet(job);
  await ask(job, isFile(inBox(job), `${job.remotePath!.replace(/[\\/]+$/, "")}/config.xml`), HOME);
  return "정상";
}
export async function fillJenkins(job: Job, dir: string, phase: Phase, off: Off) {
  const leave = jenkinsLeft(job.extras);
  if (viaOf(job) === "local") {
    const file = path.join(dir, "jenkins-home.zip");
    let count = 0;
    await off(async () => { await phase("dump"); count = await zipFolder(job.source, file, leave); });
    await phase("verify");
    return readZip(file, { count });
  }
  const file = path.join(dir, "jenkins-home.tar.gz"), home = job.remotePath!.replace(/[\\/]+$/, "");
  const top = job.container ? `${path.posix.basename(home)}/` : "";
  const tar = new Tar((name) => name.startsWith(top) && leave(name.slice(top.length)));
  const id = job.container && (await inspect(job)).all.Id;
  await greet(job);
  const work = async () => {
    await phase("dump");
    if (id) await fetchTo(job, ["cp", `${id}:${home}`, "-"], file, "젠킨스 홈 폴더를 복사하지 못함.", [tar, pack()], raw);
    else await fetchTo(job, tarOf(job, home), file, "젠킨스 홈 폴더를 복사하지 못함.", [tar, pack()]);
  };
  await (job.container && !(await isOn(job)) ? work() : off(work));
  if (!tar.top.has(`${top}config.xml`)) throw new Error("백업에 젠킨스 설정(config.xml)이 없음");
  await phase("verify");
  await readTar(file, tar);
}
