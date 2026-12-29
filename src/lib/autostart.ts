import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isRoot, system, windows } from "./platform";
import { addAct, update } from "./store";

// Starting with the PC. On Windows by the Task Scheduler: autostart.ps1 does it, here it is asked. Elsewhere a file for systemd or launchd is written here.
const TASK = "\\Backup dashboard";
const run = (file: string, args: string[], timeout: number) =>
  new Promise<{ code: number; output: string }>((done) => {
    execFile(file, args, { windowsHide: true, timeout, encoding: "buffer" }, (e, out, err) => done({ code: e ? (typeof e.code === "number" ? e.code : -1) : 0, output: new TextDecoder("euc-kr").decode(Buffer.concat([out, err])) }));
  });

const NAME = "backup-dashboard";
const places = () => (system === "mac"
  ? { file: isRoot() ? `/Library/LaunchDaemons/${NAME}.plist` : path.join(os.homedir(), `Library/LaunchAgents/${NAME}.plist`) }
  : { file: isRoot() ? `/etc/systemd/system/${NAME}.service` : path.join(os.homedir(), `.config/systemd/user/${NAME}.service`) });

// Started as root it is there for the whole PC, otherwise only for this account.
async function register(on: boolean): Promise<string> {
  const { file } = places();
  const ask = (args: string[]) => run("systemctl", [...(isRoot() ? [] : ["--user"]), ...args], 30000);
  if (!on) {
    if (system === "linux") await ask(["disable", NAME]);
    await fs.rm(file, { force: true });
    if (system === "linux") await ask(["daemon-reload"]);
    return "자동 시작을 해제했습니다. 지금 켜져 있는 대시보드는 그대로 둡니다.";
  }
  const root = process.cwd(), start = path.join(root, "start.mjs");
  const env = { PATH: [path.dirname(process.execPath), ...(process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(":")].filter((one, i, all) => one && all.indexOf(one) === i).join(":"), HOME: os.homedir() };
  await fs.mkdir(path.dirname(file), { recursive: true });
  if (system === "mac") {
    const x = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    await fs.writeFile(file, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${NAME}</string>
  <key>ProgramArguments</key><array><string>${x(process.execPath)}</string><string>${x(start)}</string></array>
  <key>WorkingDirectory</key><string>${x(root)}</string>
  <key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${x(v)}</string>`).join("")}</dict>
  <key>RunAtLoad</key><true/>
</dict></plist>
`);
    return isRoot() ? "등록했습니다. 맥이 켜지면 대시보드가 자동으로 켜집니다. 로그인하지 않아도 됩니다." : "등록했습니다. 맥에 로그인하면 대시보드가 자동으로 켜집니다.";
  }
  const q = (s: string) => `"${s.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")}"`;
  await fs.writeFile(file, `[Unit]
Description=Backup dashboard
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=${root.replaceAll("%", "%%")}
ExecStart=${q(process.execPath)} ${q(start)}
${Object.entries(env).map(([k, v]) => `Environment=${q(`${k}=${v}`)}`).join("\n")}

[Install]
WantedBy=${isRoot() ? "multi-user" : "default"}.target
`);
  await ask(["daemon-reload"]);
  const { code, output } = await ask(["enable", NAME]);
  if (code !== 0) {
    await fs.rm(file, { force: true });
    throw new Error(`하지 못했습니다: ${output.trim().slice(-200)}`);
  }
  if (isRoot()) return "등록했습니다. PC가 켜지면 대시보드가 자동으로 켜집니다. 로그인하지 않아도 됩니다.";
  const stays = await run("loginctl", ["enable-linger"], 15000); // or else it waits until this account signs in
  return stays.code === 0 ? "등록했습니다. PC가 켜지면 대시보드가 자동으로 켜집니다. 로그인하지 않아도 됩니다." : "등록했습니다. 이 PC에 로그인하면 대시보드가 자동으로 켜집니다.";
}

export async function autostart() {
  if (!windows) return existsSync(places().file);
  const { code, output } = await run("schtasks.exe", ["/query", "/tn", TASK], 15000);
  return code === 0 || /access is denied|액세스가 거부/i.test(output); // there, but made before everyone was allowed to see it
}

let busy = false;
export async function setAutostart(on: boolean) {
  if (busy) throw new Error("윈도우가 띄운 허용 창에 먼저 답하세요. 안 보이면 작업 표시줄에서 깜빡이는 방패 모양을 누르세요.");
  busy = true;
  if (!windows) {
    try {
      const said = await register(on);
      await update((d) => addAct(d, null, `자동 시작을 ${on ? "켰습니다" : "껐습니다"}.`));
      return said;
    } finally {
      busy = false;
    }
  }
  const file = path.join(os.tmpdir(), `backup-dashboard-${randomUUID()}.json`);
  try {
    await run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(process.cwd(), "autostart.ps1"), on ? "on" : "off", "-Say", file], 5 * 60 * 1000);
    const said = await fs.readFile(file, "utf8").then((t) => JSON.parse(t) as { ok: boolean; message: string }, () => null);
    if (!said) throw new Error("윈도우의 답을 받지 못했습니다. 다시 눌러 보세요.");
    if (!said.ok) throw new Error(said.message);
    await update((d) => addAct(d, null, `자동 시작을 ${on ? "켰습니다" : "껐습니다"}.`));
    return said.message;
  } finally {
    busy = false;
    await fs.rm(file, { force: true }).catch(() => {});
  }
}
