import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { exec } from "./exec";
import { isRoot, system } from "./platform";

// The services of Linux (systemd) and the Mac (launchd), with the same names for their states as on Windows.
const DENIED = (name: string) => new Error(`"${name}" 서비스를 끄고 켤 권한이 없습니다. 프로그램을 관리자 권한(sudo)으로 켜야 합니다.`);

// On the Mac a service is known by its label, and its file is called the same. Those of Homebrew are in the folder of the person.
function plist(label: string) {
  const file = `${label}.plist`;
  const everyone = path.join("/Library/LaunchDaemons", file);
  if (existsSync(everyone)) return { file: everyone, domain: "system" };
  const own = path.join(os.homedir(), "Library/LaunchAgents", file);
  if (existsSync(own)) return { file: own, domain: `gui/${process.getuid!()}` };
  throw new Error(`서비스를 찾을 수 없습니다: ${label}`);
}

export async function unixState(name: string): Promise<string> {
  if (system === "mac") {
    const { domain } = plist(name);
    const { code, output } = await exec("launchctl", ["print", `${domain}/${name}`]);
    if (code !== 0) return "STOPPED"; // its file is there, but it is not loaded
    return /^\s*state = running/m.test(output) ? "RUNNING" : "LOADED";
  }
  const { code, output } = await exec("systemctl", ["show", "-p", "LoadState", "-p", "ActiveState", "--", name]);
  const load = /^LoadState=(.*)$/m.exec(output)?.[1], active = /^ActiveState=(.*)$/m.exec(output)?.[1];
  if (load === "not-found") throw new Error(`서비스를 찾을 수 없습니다: ${name}`);
  const state = { active: "RUNNING", reloading: "RUNNING", inactive: "STOPPED", failed: "STOPPED", activating: "START_PENDING", deactivating: "STOP_PENDING" }[active ?? ""];
  if (code !== 0 || !state) throw new Error(`서비스 상태를 확인하지 못했습니다: ${name} (${code})`);
  return state;
}

export async function unixControl(name: string, verb: "stop" | "start") {
  let args: string[];
  if (system === "mac") {
    const { file, domain } = plist(name);
    // Only stopped it would be started again at once by launchd, so it is taken out and put back.
    args = verb === "stop" ? ["bootout", `${domain}/${name}`] : (await unixState(name)) === "LOADED" ? ["kickstart", `${domain}/${name}`] : ["bootstrap", domain, file];
  } else args = ["--no-ask-password", verb, "--", name];
  const { code, output } = await exec(system === "mac" ? "launchctl" : "systemctl", args);
  if (code !== 0 && /access denied|authentication|not permitted|permission|privileges/i.test(output)) throw DENIED(name);
}

// Whether a service could be switched off. Only looks.
export function unixMay(name: string) {
  if (!isRoot() && !(system === "mac" && plist(name).domain !== "system")) throw DENIED(name);
}
