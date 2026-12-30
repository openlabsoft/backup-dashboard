import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import { languageOf } from "./languages";
import { system } from "./platform";
import type { System } from "./types";

// The language in which this PC shows itself to its person. The program often runs as an account of the system, whose own language can be another one (English on many PCs),
// so then that of the person who signed in last is asked for. Not what Node says: that is the format of dates and numbers.
export type Ways = { system: System; env: NodeJS.ProcessEnv; account: string; ask: (file: string, args: string[]) => Promise<string>; file: (at: string) => Promise<string> };
const real: Ways = {
  system, env: process.env, get account() { return os.userInfo().username; },
  ask: (file, args) => new Promise((done) => { execFile(file, args, { windowsHide: true, timeout: 5000 }, (e, out) => done(e ? "" : out)); }),
  file: (at) => fs.readFile(at, "utf8").catch(() => ""),
};

type Found = { tag?: string; sure: boolean }; // sure: it is that of a person, not only what the PC was set up with

async function onWindows({ env, account, ask }: Ways): Promise<Found> {
  const value = async (key: string, name: string) => new RegExp(`^\\s+${name}\\s+REG_\\w+\\s+(\\S+)`, "m").exec(await ask("reg.exe", ["query", key, "/v", name]))?.[1].split("\\0")[0];
  let home: string | undefined = "HKCU";
  if (/^SYSTEM$|\$$/i.test(account) || /\\(config\\systemprofile|ServiceProfiles\\[^\\]+)\\?$/i.test(env.USERPROFILE ?? "")) {
    const who = await value("HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\LogonUI", "LastLoggedOnUserSID");
    home = who && await value(`HKU\\${who}\\Control Panel\\International`, "LocaleName") ? `HKU\\${who}` : undefined; // there only while that person is signed in
  }
  const own = home && (await value(`${home}\\Control Panel\\Desktop`, "PreferredUILanguages") ?? await value(`${home}\\Control Panel\\Desktop\\MuiCached`, "MachinePreferredUILanguages"));
  if (own) return { tag: own, sure: true };
  const control = "HKLM\\SYSTEM\\CurrentControlSet\\Control", all = await value(`${control}\\MUI\\Settings`, "PreferredUILanguages");
  if (all) return { tag: all, sure: !!home };
  // Only a number then. Which language that is, stands with those that are installed.
  const number = parseInt(await value(`${control}\\Nls\\Language`, "InstallLanguage") ?? "", 16);
  const installed = (await ask("reg.exe", ["query", `${control}\\MUI\\UILanguages`, "/s", "/v", "LCID"])).matchAll(/UILanguages\\([\w-]+)\s+LCID\s+REG_DWORD\s+0x([\da-f]+)/gi);
  return { tag: [...installed].find(([, , lcid]) => parseInt(lcid, 16) === number)?.[1], sure: !!home };
}

async function onMac({ account, ask }: Ways): Promise<Found> {
  const first = async (where: string) => /[a-z]{2,3}(-\w+)*/i.exec(await ask("defaults", ["read", where, "AppleLanguages"]))?.[0];
  if (account !== "root") return { tag: await first("-g"), sure: true };
  const who = (await ask("stat", ["-f", "%Su", "/dev/console"])).trim(), own = /^[\w.-]+$/.test(who) && who !== "root" ? await first(`/Users/${who}/Library/Preferences/.GlobalPreferences`) : undefined;
  return own ? { tag: own, sure: true } : { tag: await first("/Library/Preferences/.GlobalPreferences"), sure: false };
}

async function onLinux({ env, file }: Ways): Promise<Found> {
  const real = (one?: string) => (one && !/^(C|POSIX)\b/i.test(one) ? one : undefined);
  const saved = async (at: string) => real(/^\s*LANG=["']?([^"'\s]+)/m.exec(await file(at))?.[1]);
  return { tag: real(env.LC_ALL) ?? real(env.LC_MESSAGES) ?? real(env.LANG) ?? await saved("/etc/locale.conf") ?? await saved("/etc/default/locale"), sure: true };
}

// English when there is no translation for it.
export async function readOsLanguage(ways: Ways = real): Promise<{ id: string; sure: boolean }> {
  const { tag, sure } = await (ways.system === "windows" ? onWindows : ways.system === "mac" ? onMac : onLinux)(ways);
  return { id: (tag && languageOf(tag)) || "en", sure: sure && !!tag };
}
