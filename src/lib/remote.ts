import { FIXED } from "./fixed";
import { always, check, sleep } from "./cancel";
import { docker as local } from "./docker";
import { exec, stream } from "./exec";
import { meet, reach, service, sudo, systemThere, unixLine, windowsLine, winThere } from "./there";
import type { Job, StepId } from "./types";

// Forgejo and GitLab run on Linux: in Docker on this PC, or on a computer reached over SSH (there in Docker too, or not).
export type Remote = Pick<Job, "type" | "via" | "container" | "host" | "port" | "keyFile" | "remotePath" | "service">;

const FORGEJO_USER = "git"; // Forgejo refuses to run as root
const SECRETS = "/etc/gitlab/gitlab-secrets.json";


// A command there; `raw`: one of Docker itself instead of one inside the container.
function line(r: Remote, cmd: string[], user?: string, raw = false): [string, string[]] {
  const inside = raw ? cmd : r.container ? ["exec", ...(user ? ["-u", user] : []), r.container, ...cmd] : cmd;
  if (r.via !== "ssh") { const { file, args } = local(inside); return [file, args]; }
  if (winThere(r)) return ["ssh", [...reach(r), windowsLine(r.container ? ["docker", ...inside] : inside)]];
  return ["ssh", [...reach(r), unixLine([...sudo(r, r.container ? undefined : user), ...(r.container ? ["docker"] : []), ...inside])]];
}

// WSL answers in letters of two bytes, with zeros between them, when there is no Linux in it.
export function reason(output: string): string | undefined {
  if (/LOCAL_SYSTEM_NOT_SUPPORTED/.test(output)) return "도커가 WSL 안에 있고 백업 대시보드는 시스템 계정으로 켜져 있어서 바로 연결할 수 없음. WSL에 SSH로 연결 필요";
  if (/\0|docker: (command )?not found|no installed distributions|DISTRO_NOT_FOUND/i.test(output)) return "이 PC에 도커가 없음";
  if (/ENOENT/.test(output)) return /docker/.test(output) ? "이 PC에 도커가 없음" : "이 PC에 SSH 프로그램이 없음";
  if (/no such (container|object)/i.test(output)) return "그 이름의 컨테이너가 없음";
  if (/is not running/i.test(output)) return "컨테이너가 꺼져 있음";
  if (/docker (api|daemon)|error during connect/i.test(output)) return "도커가 켜져 있지 않거나 쓸 권한이 없음";
  if (/identification has changed|host key verification failed/i.test(output)) return "서버의 신원이 전과 다름. 서버를 새로 설치한 경우 이 PC의 known_hosts 파일에서 그 서버 삭제 필요";
  if (/permission denied \(/i.test(output)) return "SSH 로그인 실패. 계정 또는 키 파일 문제";
  if (/could not resolve|timed out|connection refused|no route to host|unreachable/i.test(output)) return "서버에 연결할 수 없음. 주소 또는 포트 문제";
  if (/Access is denied|액세스가 거부|Cannot open .* service/i.test(output)) return "그 계정에 관리자 권한이 없음";
  if (/sudo: .*(password|askpass|terminal)/i.test(output)) return "그 계정이 비밀번호 없이 sudo를 쓸 수 없음";
  if (/no space left/i.test(output)) return "서버의 용량이 모자람";
}

export const wrong = (what: string, output: string) => new Error(reason(output) ?? `${what} ${output.trim().slice(-300)}`.trim());

async function ask(r: Remote, cmd: string[], what: string, user?: string, raw = false) {
  const problem = await meet(r);
  if (problem) throw wrong(what, problem);
  const { code, output } = await exec(...line(r, cmd, user, raw));
  if (code !== 0) throw wrong(what, output);
  return output;
}

export const docker = (r: Remote, cmd: string[], what: string) => ask(r, cmd, what, undefined, true);

// Writes what the command prints to a file here.
async function fetchTo(r: Remote, cmd: string[], target: string, what: string, user?: string, total?: number, raw = false) {
  const [file, args] = line(r, cmd, user, raw);
  const { code, output } = await stream(file, args, target, undefined, total);
  if (code !== 0) throw wrong(what, output);
}

// Installed by hand it is outside the places sudo looks in on some systems.
const forgejo = (r: Remote) => (r.container ? "forgejo" : "/usr/local/bin/forgejo");

const folder = (r: Remote) => r.remotePath!.replace(/\/+$/, "") || "/";

// A backup written to another folder than the one that is looked in would stay on the server every time.
async function checkFolder(r: Remote) {
  const settings = await ask(r, ["cat", "/opt/gitlab/embedded/service/gitlab-rails/config/gitlab.yml"], "연결됐지만 GitLab의 설정을 읽을 수 없음");
  const real = settings.match(/^ {2}backup:\s*\n(?:(?: {4}.*| *#.*|\s*)\n)*? {4}path: *["']?([^"'\n#]+)/m)?.[1].trim().replace(/\/+$/, "");
  if (real && real !== folder(r)) throw new Error(`GitLab은 백업을 다른 폴더에 저장함: ${real}`);
  await ask(r, ["test", "-d", folder(r)], "연결됐지만 GitLab의 백업 폴더가 없음. 위치 문제");
}

// Only looks: nothing is written.
export async function testRemote(r: Remote): Promise<string> {
  await ask(r, ["true"], "");
  if (r.type === "forgejo") {
    await ask(r, ["test", "-r", r.remotePath!], "연결됐지만 설정 파일을 읽을 수 없음. 설정 파일 위치 문제", FORGEJO_USER);
    await ask(r, [forgejo(r), "--version"], "연결됐지만 Forgejo를 찾을 수 없음", FORGEJO_USER);
    return "정상";
  }
  await ask(r, ["test", "-f", SECRETS], "연결됐지만 GitLab을 찾을 수 없음");
  await checkFolder(r);
  return "정상";
}

// One zip with the database, the repositories and app.ini. It is sent here while it is made and leaves nothing behind there. The server is off meanwhile: in Docker a second container with the same files makes it.
export async function dumpForgejo(r: Remote, target: string) {
  const dump = ["dump", "--config", r.remotePath!, "--type", "zip", "--file", "-", "--quiet"], failed = "forgejo dump가 실패함";
  if (!r.container) return fetchTo(r, [forgejo(r), ...dump], target, failed, FORGEJO_USER);
  const [image, network, ...env] = (await docker(r, ["inspect", "-f", "{{.Image}}{{println}}{{.HostConfig.NetworkMode}}{{println}}{{range .Config.Env}}{{println .}}{{end}}", r.container], "컨테이너의 설정을 읽을 수 없음")).split(/\r?\n/).map((l) => l.trim());
  const helper = `${r.container}-backup-dashboard`;
  const away = () => docker(r, ["rm", "-f", helper], "").then(() => {}, () => {});
  await away(); // left by a backup that was cut off
  try {
    const places = env.filter((e) => /^(GITEA|FORGEJO)_(WORK_DIR|CUSTOM|APP_INI|TEMP)=/.test(e)).flatMap((e) => ["-e", e]);
    await fetchTo(r, ["run", "--rm", "--name", helper, "--volumes-from", r.container, "--network", network === "default" ? "bridge" : network, "-u", FORGEJO_USER, ...places, "--entrypoint", forgejo(r), image, ...dump], target, failed, undefined, undefined, true);
  } finally {
    await always(away);
  }
}

// Switching the server off and on again, so that nobody changes anything while it is backed up. Of GitLab only the two parts through which people work: its own backup needs the others.
export const REMOTE = "/remote"; // instead of the name of a service of this PC
const PARTS = ["puma", "sidekiq"];
const nameOf = (r: Remote) => (r.type === "jenkins" ? "젠킨스" : r.type === "teamcity" ? "팀시티" : "Forgejo");
const unit = (r: Remote) => r.service || (r.type === "teamcity" && winThere(r) ? "TeamCity" : r.type === "jenkins" && systemThere(r) === "mac" ? "homebrew.mxcl.jenkins-lts" : r.type === "jenkins" || r.type === "teamcity" ? r.type : "forgejo");
const START = FIXED.away;

export async function lookPower(r: Remote) {
  await meet(r); // the usual name of the service depends on it
  if (r.type === "gitlab") {
    const said = await ask(r, ["gitlab-ctl", "status", "puma"], "GitLab을 끄고 켤 수 없음");
    if (!/^run:/m.test(said)) throw new Error("GitLab이 켜져 있지 않음");
  } else if (r.container) await docker(r, ["inspect", "-f", "{{.State.Running}}", r.container], "컨테이너를 끄고 켤 수 없음");
  else await ask(r, service(r, "look", unit(r)), `서버에서 "${unit(r)}" 서비스를 찾을 수 없음`);
}

export async function stopRemote(r: Remote) {
  await meet(r);
  if (r.type === "gitlab") for (const part of PARTS) await ask(r, ["gitlab-ctl", "stop", part], "GitLab을 끄지 못함");
  else if (r.container) await docker(r, ["stop", "-t", "60", r.container], "컨테이너를 끄지 못함");
  else await ask(r, service(r, "stop", unit(r)), `${nameOf(r)}를 끄지 못함`);
}

export async function startRemote(r: Remote) {
  const start = async () => {
    await meet(r);
    if (r.type === "gitlab") for (const part of [...PARTS].reverse()) await ask(r, ["gitlab-ctl", "start", part], "GitLab");
    else if (r.container) await docker(r, ["start", r.container], nameOf(r));
    else await ask(r, service(r, "start", unit(r)), nameOf(r));
  };
  for (const end = Date.now() + START; ; await sleep(3000)) { // the line to the server can be down for a moment
    try {
      return await start();
    } catch (e) {
      if (Date.now() > end) throw new Error(`서버를 다시 켜지 못함. 직접 켜야 함. ${(e as Error).message}`);
    }
  }
}

export async function remoteAnswers(r: Remote) {
  const up = async () => {
    if (r.type === "gitlab") return /^run:/m.test(await ask(r, ["gitlab-ctl", "status", "puma"], ""));
    if (!r.container) return (await ask(r, service(r, "state", unit(r)), "")).trim() === "active";
    return /^true (healthy|none)$/.test((await docker(r, ["inspect", "-f", "{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}", r.container], "")).trim());
  };
  for (const end = Date.now() + START; Date.now() < end; await sleep(2000)) if (await up().catch(() => false)) return;
  throw new Error("서버를 켰지만 응답하지 않음. 서버 확인 필요");
}

type Phase = (step: StepId) => Promise<void>;

// GitLab writes its backup to a file there first. `id` marks the ones of this backup, so that no other is ever removed.
export async function backupGitlab(r: Remote, id: string, stamp: string, files: { backup: string; config: string }, phase: Phase, always: (work: () => Promise<void>) => Promise<void>, off: (work: () => Promise<void>) => Promise<void>) {
  const mark = `dashboard-${id.slice(0, 8)}`;
  const dir = folder(r);
  const there = `${dir}/${mark}-${stamp}_gitlab_backup.tar`;
  const tidy = () => ask(r, ["find", dir, "-maxdepth", "1", "-name", `${mark}-*_gitlab_backup.tar`, "-delete"], "서버에 남은 백업 파일을 지우지 못함").then(() => {});
  await checkFolder(r);
  await tidy(); // left by a backup that was cut off
  try {
    await off(async () => {
      await phase("dump");
      // The copy strategy: files that change meanwhile do not make it fail.
      await ask(r, ["gitlab-backup", "create", `BACKUP=${mark}-${stamp}`, "STRATEGY=copy"], "gitlab-backup이 실패함");
    });
    await ask(r, ["test", "-s", there], "백업은 만들어졌지만 백업 폴더에 없음. GitLab의 백업 폴더 위치 문제");
    await phase("fetch");
    const size = Number(await ask(r, ["stat", "-c", "%s", there], "").catch((e) => { check(); return void console.error("size not known", e); })); // only to show how far it is
    await fetchTo(r, ["cat", there], files.backup, "백업 파일을 가져오지 못함", undefined, size || undefined);
    await phase("config");
    await fetchTo(r, ["tar", "-cf", "-", "-C", "/etc", "gitlab"], files.config, "설정과 비밀키를 가져오지 못함");
    await phase("compare");
    return (await ask(r, ["sha256sum", there], "원본을 확인하지 못함")).trim().split(/\s/)[0];
  } finally {
    await always(() => tidy().catch(console.error));
  }
}

