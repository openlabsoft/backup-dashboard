import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createGzip } from "node:zlib";
import { ask, fetchTo, greet, shell } from "./call";
import { always } from "./cancel";
import { inspect, type Off } from "./containers";
import { exec } from "./exec";
import type { Phase } from "./fill";
import { viaOf } from "./held";
import { windows } from "./platform";
import { docker, wrong } from "./remote";
import { readTar, Tar } from "./tar";
import { inBox as there, isFile, isFolder, ps, tarOf, winThere } from "./there";
import type { Job } from "./types";
import { readZip, zipFolder } from "./zip";

// TeamCity saves itself with the tool that comes with it, while the server is off. What builds have made is not part of that, and is taken along by itself.
const RESULTS = "system/artifacts";
const SETTINGS = "config/main-config.xml";
const pack = () => createGzip({ level: 1 });
const raw = { raw: true };
const flags = (job: Job) => ["backup", "-C", "-D", "-U", "-P", ...(job.extras?.includes("logs") ? ["-L"] : [])];
const failed = "maintainDB가 실패함.";
const NOT_HERE = "팀시티 데이터 폴더가 아님. config/main-config.xml이 없음";
const home = (job: Job) => (job.remotePath || "").replace(/[\\/]+$/, "");

// Where its programs are, installed by hand.
const USUAL = windows ? ["C:\\TeamCity\\bin", "D:\\TeamCity\\bin", path.join(process.env.ProgramFiles ?? "C:\\Program Files", "TeamCity", "bin")] : ["/opt/TeamCity/bin", "/opt/teamcity/bin", "/opt/JetBrains/TeamCity/bin"];
function tool(job: Job) {
  const name = windows ? "maintainDB.cmd" : "maintainDB.sh";
  const found = (job.tools ? [job.tools] : USUAL).map((dir) => path.join(dir, name)).find((f) => existsSync(f));
  if (!found) throw new Error(`${name} 파일을 찾을 수 없음. 팀시티 프로그램의 bin 폴더 위치 필요`);
  return found;
}
// The same on a Linux computer: `$1` the data folder, `$2` the folder of the programs when it is known. It runs with the account that the data belongs to, and what it made goes out as it is.
const FIND = 'for d in "$2" /opt/TeamCity/bin /opt/teamcity/bin /opt/JetBrains/TeamCity/bin; do [ -n "$d" ] && [ -f "$d/maintainDB.sh" ] && b=$d && break; done; [ -n "$b" ] || { echo "BD-NO-TOOL" >&2; exit 9; }';
const MAKE = `${FIND}; o=$(stat -c %U "$1" 2>/dev/null || stat -f %Su "$1"); t=$(mktemp -d); chown "$o" "$t"; data=$1; shift 2; if [ -z "$JAVA_HOME$JRE_HOME" ] && [ ! -d "$b/../jre" ] && [ -x /usr/libexec/java_home ] && JAVA_HOME=$(/usr/libexec/java_home 2>/dev/null); then export JAVA_HOME; elif [ -z "$JAVA_HOME$JRE_HOME" ] && [ ! -d "$b/../jre" ] && j=$(command -v java); then JAVA_HOME=$(dirname "$(dirname "$(readlink -f "$j")")"); export JAVA_HOME; fi; if [ "$(id -u)" = 0 ] && command -v runuser >/dev/null; then runuser -u "$o" -- "$b/maintainDB.sh" "$@" -A "$data" -F "$t/teamcity" >&2; elif [ "$(id -u)" = 0 ]; then sudo -n -E -u "$o" "$b/maintainDB.sh" "$@" -A "$data" -F "$t/teamcity" >&2; else "$b/maintainDB.sh" "$@" -A "$data" -F "$t/teamcity" >&2; fi; r=$?; [ $r = 0 ] && cat "$t/teamcity.zip"; rm -rf "$t"; exit $r`;
// On Windows. Started through cmd.exe, which takes a % for a name of its own.
const FIND_WINDOWS = '$b=@($args[1],"C:\\TeamCity\\bin","D:\\TeamCity\\bin","$env:ProgramFiles\\TeamCity\\bin")|Where-Object{$_ -and (Test-Path -LiteralPath "$_\\maintainDB.cmd")}|Select-Object -First 1;if(!$b){[Console]::Error.WriteLine("BD-NO-TOOL");exit 9}';
const MAKE_WINDOWS = `${FIND_WINDOWS};$d=$args[0];if("$b$d" -match '%'){[Console]::Error.WriteLine('% in the name of a folder');exit 8}
$t=Join-Path $env:TEMP ('bd-'+[guid]::NewGuid().ToString('N'));$null=New-Item -ItemType Directory $t;$c=1
try{$ErrorActionPreference='Continue';Set-Location -LiteralPath $b;$w=@($args|Select-Object -Skip 2);& .\\maintainDB.cmd @w -A $d -F "$t\\teamcity" 2>&1|ForEach-Object{[Console]::Error.WriteLine("$_")};$c=$LASTEXITCODE
if($c -eq 0){$s=[IO.File]::OpenRead("$t\\teamcity.zip");$o=[Console]::OpenStandardOutput();$s.CopyTo($o,1048576);$o.Flush();$s.Close()}}finally{Set-Location $env:TEMP;Remove-Item -LiteralPath $t -Recurse -Force};exit $c`;
const noTool = (e: Error) => (/BD-NO-TOOL/.test(e.message) ? new Error("서버에서 maintainDB를 찾을 수 없음. 팀시티 프로그램의 bin 폴더 위치 필요") : e);

export async function testTeamcity(job: Job): Promise<string> {
  if (viaOf(job) === "local") {
    if (!(await fs.stat(path.join(job.source, SETTINGS)).catch(() => null))) throw new Error(NOT_HERE);
    tool(job);
    return "정상";
  }
  if (job.container) {
    await inspect(job);
    await ask(job, shell('test -f "${TEAMCITY_DIST:-/opt/teamcity}/bin/maintainDB.sh"'), "연결됐지만 팀시티 서버가 아님. maintainDB.sh가 없음");
  } else {
    await greet(job);
    await ask(job, winThere(job) ? ps(FIND_WINDOWS, home(job), job.tools ?? "") : shell(FIND, home(job), job.tools ?? ""), "").catch((e) => { throw noTool(e as Error); });
  }
  await ask(job, isFile(there(job), `${home(job)}/${SETTINGS}`), `연결됐지만 ${NOT_HERE}`);
  return "정상";
}

async function make(job: Job, target: string) {
  if (viaOf(job) === "local") {
    const without = target.replace(/\.zip$/, "");
    if (!windows) {
      const words = [job.source, path.dirname(tool(job)), ...flags(job)];
      await fetchTo(job, shell(MAKE, ...words), target, failed, []);
      return;
    }
    const file = tool(job);
    if ([file, job.source, target].some((p) => p.includes("%"))) throw new Error("폴더 이름에 %가 있어서 maintainDB를 실행할 수 없음");
    const line = [file, ...flags(job), "-A", job.source, "-F", without].map((w) => (/^-\w$|^backup$/.test(w) ? w : `"${w}"`)).join(" ");
    const { code, output } = await exec(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${line}"`], { cwd: path.dirname(file), windowsVerbatimArguments: true });
    if (code !== 0 || !existsSync(target)) throw wrong(failed, output);
    return;
  }
  if (!job.container) return void await fetchTo(job, winThere(job) ? ps(MAKE_WINDOWS, home(job), job.tools ?? "", ...flags(job)) : shell(MAKE, home(job), job.tools ?? "", ...flags(job)), target, failed, []).catch((e) => { throw noTool(e as Error); });
  // The server is off, so another container with the same folders and settings does it.
  const { all } = await inspect(job), helper = `${all.Name.slice(1)}-backup-dashboard`, net = all.HostConfig.NetworkMode;
  const away = () => docker(job, ["rm", "-f", helper], "").then(() => {}, () => {});
  await away(); // left by a backup that was cut off
  try {
    const env = (all.Config.Env ?? []).filter((e) => /^(TEAMCITY_|JAVA_HOME=)/.test(e) && !/^TEAMCITY_SERVER_/.test(e)).flatMap((e) => ["-e", e]);
    await fetchTo(job, ["run", "--rm", "--name", helper, "--volumes-from", all.Id, "--network", net === "default" ? "bridge" : net, ...env, "--entrypoint", "sh", all.Image,
      "-c", '"${TEAMCITY_DIST:-/opt/teamcity}/bin/maintainDB.sh" "$@" -F /tmp/teamcity >&2 && cat /tmp/teamcity.zip', "sh", ...flags(job), "-A", home(job)], target, failed, [], raw);
  } finally {
    await always(away);
  }
}

export async function fillTeamcity(job: Job, dir: string, phase: Phase, off: Off) {
  const zip = path.join(dir, "teamcity.zip"), wanted = job.extras?.includes("artifacts"), here = viaOf(job) === "local";
  const results = path.join(dir, here ? "artifacts.zip" : "artifacts.tar.gz"), tar = new Tar();
  let files = 0, some = false;
  const work = async () => {
    await phase("dump");
    await make(job, zip);
    if (!some) return;
    if (here) files = await zipFolder(path.join(job.source, ...RESULTS.split("/")), results, [], false);
    else if (job.container) await fetchTo(job, ["cp", `${(await inspect(job)).all.Id}:${home(job)}/${RESULTS}`, "-"], results, "빌드 결과물을 복사하지 못함.", [tar, pack()], raw);
    else await fetchTo(job, tarOf(job, `${home(job)}/system`, "artifacts"), results, "빌드 결과물을 복사하지 못함.", [tar, pack()]);
  };
  await greet(job);
  const on = !job.container || here || (await inspect(job)).all.State.Running;
  // Before the first build there are none.
  if (wanted) some = here ? existsSync(path.join(job.source, ...RESULTS.split("/"))) : !on || await ask(job, isFolder(there(job), `${home(job)}/${RESULTS}`), "").then(() => true, () => false);
  await (on ? off(work) : work());
  await phase("verify");
  await readZip(zip, { needs: ["export.report", "version.txt", SETTINGS] });
  if (some && here) await readZip(results, { count: files });
  else if (some) await readTar(results, tar);
}
