import { check } from "./cancel";
import { exec, stream } from "./exec";
import type { Job, StepId } from "./types";

// Forgejo and GitLab run on Linux: in Docker on this PC, or on a computer reached over SSH (there in Docker too, or not).
export type Remote = Pick<Job, "type" | "via" | "container" | "host" | "port" | "keyFile" | "remotePath">;

const FORGEJO_USER = "git"; // Forgejo refuses to run as root
const SECRETS = "/etc/gitlab/gitlab-secrets.json";

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

function line(r: Remote, cmd: string[], user?: string): [string, string[]] {
  const inside = r.container ? ["exec", ...(user ? ["-u", user] : []), r.container, ...cmd] : cmd;
  if (r.via !== "ssh") return ["docker", inside];
  // Never asks anything: signing in works with a key, and the account may use sudo without a password.
  const options = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=30", "-o", "StrictHostKeyChecking=accept-new", ...(r.port ? ["-p", String(r.port)] : []), ...(r.keyFile ? ["-i", r.keyFile] : [])];
  const there = ["sudo", "-n", ...(r.container ? ["docker"] : user ? ["-u", user] : []), ...inside];
  return ["ssh", [...options, "--", r.host!, there.map(quote).join(" ")]];
}

function reason(output: string): string | undefined {
  if (/ENOENT/.test(output)) return /docker/.test(output) ? "이 PC에 도커가 없습니다." : "이 PC에 SSH 프로그램이 없습니다.";
  if (/no such container/i.test(output)) return "그 이름의 컨테이너가 없습니다.";
  if (/is not running/i.test(output)) return "컨테이너가 꺼져 있습니다.";
  if (/docker (api|daemon)|error during connect/i.test(output)) return "도커가 켜져 있지 않거나 쓸 권한이 없습니다.";
  if (/identification has changed|host key verification failed/i.test(output)) return "서버의 신원이 전과 다릅니다. 서버를 새로 설치한 것이 맞으면 이 PC의 known_hosts 파일에서 그 서버를 지우세요.";
  if (/permission denied \(/i.test(output)) return "SSH로 로그인하지 못했습니다. 계정과 키 파일을 확인하세요.";
  if (/could not resolve|timed out|connection refused|no route to host|unreachable/i.test(output)) return "서버에 연결할 수 없습니다. 주소와 포트를 확인하세요.";
  if (/sudo: .*(password|askpass|terminal)/i.test(output)) return "그 계정이 비밀번호 없이 sudo를 쓸 수 없습니다.";
  if (/no space left/i.test(output)) return "서버의 용량이 모자랍니다.";
}

const wrong = (what: string, output: string) => new Error(reason(output) ?? `${what} ${output.trim().slice(-300)}`.trim());

async function ask(r: Remote, cmd: string[], what: string, user?: string) {
  const { code, output } = await exec(...line(r, cmd, user));
  if (code !== 0) throw wrong(what, output);
  return output;
}

// Writes what the command prints to a file here.
async function fetchTo(r: Remote, cmd: string[], target: string, what: string, user?: string, total?: number) {
  const [file, args] = line(r, cmd, user);
  const { code, output } = await stream(file, args, target, undefined, total);
  if (code !== 0) throw wrong(what, output);
}

// Installed by hand it is outside the places sudo looks in on some systems.
const forgejo = (r: Remote) => (r.container ? "forgejo" : "/usr/local/bin/forgejo");

const folder = (r: Remote) => r.remotePath!.replace(/\/+$/, "") || "/";

// A backup written to another folder than the one that is looked in would stay on the server every time.
async function checkFolder(r: Remote) {
  const settings = await ask(r, ["cat", "/opt/gitlab/embedded/service/gitlab-rails/config/gitlab.yml"], "연결됐지만 GitLab의 설정을 읽을 수 없습니다.");
  const real = settings.match(/^ {2}backup:\s*\n(?:(?: {4}.*| *#.*|\s*)\n)*? {4}path: *["']?([^"'\n#]+)/m)?.[1].trim().replace(/\/+$/, "");
  if (real && real !== folder(r)) throw new Error(`GitLab은 백업을 다른 폴더에 저장합니다: ${real}`);
  await ask(r, ["test", "-d", folder(r)], "연결됐지만 GitLab의 백업 폴더가 없습니다. 위치를 확인하세요.");
}

// Only looks: nothing is written.
export async function testRemote(r: Remote): Promise<string> {
  await ask(r, ["true"], "");
  if (r.type === "forgejo") {
    await ask(r, ["test", "-r", r.remotePath!], "연결됐지만 설정 파일을 읽을 수 없습니다. 설정 파일 위치를 확인하세요.", FORGEJO_USER);
    const version = (await ask(r, [forgejo(r), "--version"], "연결됐지만 Forgejo를 찾을 수 없습니다.", FORGEJO_USER)).match(/\d+\.\d+\.\d+/)?.[0];
    return `정상입니다. Forgejo ${version ?? ""}에 연결했습니다.`.replace(" 에", "에");
  }
  await ask(r, ["test", "-f", SECRETS], "연결됐지만 GitLab을 찾을 수 없습니다.");
  await checkFolder(r);
  return "정상입니다. GitLab에 연결했습니다.";
}

// One zip with the database, the repositories and app.ini. It is sent here while it is made and leaves nothing behind there.
export async function dumpForgejo(r: Remote, target: string) {
  await fetchTo(r, [forgejo(r), "dump", "--config", r.remotePath!, "--type", "zip", "--file", "-", "--quiet"], target, "forgejo dump가 실패했습니다.", FORGEJO_USER);
}

type Phase = (step: StepId) => Promise<void>;

// GitLab writes its backup to a file there first. `id` marks the ones of this backup, so that no other is ever removed.
export async function backupGitlab(r: Remote, id: string, stamp: string, files: { backup: string; config: string }, phase: Phase, always: (work: () => Promise<void>) => Promise<void>) {
  const mark = `dashboard-${id.slice(0, 8)}`;
  const dir = folder(r);
  const there = `${dir}/${mark}-${stamp}_gitlab_backup.tar`;
  const tidy = () => ask(r, ["find", dir, "-maxdepth", "1", "-name", `${mark}-*_gitlab_backup.tar`, "-delete"], "서버에 남은 백업 파일을 지우지 못했습니다.").then(() => {});
  await checkFolder(r);
  await tidy(); // left by a backup that was cut off
  try {
    await phase("dump");
    // The copy strategy: files that change meanwhile do not make it fail.
    await ask(r, ["gitlab-backup", "create", `BACKUP=${mark}-${stamp}`, "STRATEGY=copy"], "gitlab-backup이 실패했습니다.");
    await ask(r, ["test", "-s", there], "백업은 만들어졌지만 백업 폴더에 없습니다. GitLab의 백업 폴더 위치를 확인하세요.");
    await phase("fetch");
    const size = Number(await ask(r, ["stat", "-c", "%s", there], "").catch((e) => { check(); return void console.error("size not known", e); })); // only to show how far it is
    await fetchTo(r, ["cat", there], files.backup, "백업 파일을 가져오지 못했습니다.", undefined, size || undefined);
    await phase("config");
    await fetchTo(r, ["tar", "-cf", "-", "-C", "/etc", "gitlab"], files.config, "설정과 비밀키를 가져오지 못했습니다.");
    await phase("compare");
    return (await ask(r, ["sha256sum", there], "원본을 확인하지 못했습니다.")).trim().split(/\s/)[0];
  } finally {
    await always(() => tidy().catch(console.error));
  }
}

