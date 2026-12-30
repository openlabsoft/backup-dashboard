// Run after build. No operating system is asked: its answers are made up here, and nothing is sent.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { readOsLanguage } = require("../dist/lib/os-language.js");
const { languageOf } = require("../dist/lib/languages.js");

const DESK = "\\Control Panel\\Desktop", MUI = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\MUI\\Settings";
const WHO = "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\LogonUI|LastLoggedOnUserSID";
const windows = (values, account = "me", env = {}) => readOsLanguage({ system: "windows", account, env, file: async () => "",
  ask: async (_, [, key, how, name]) => (how === "/s" ? values.installed ?? "" : values[`${key}|${name}`] ? `\r\n${key}\r\n    ${name}    REG_SZ    ${values[`${key}|${name}`]}\r\n\r\n` : "") });

test("Windows", async () => {
  assert.deepEqual(await windows({ [`HKCU${DESK}|PreferredUILanguages`]: "ko-KR\\0en-US" }), { id: "ko", sure: true });
  assert.deepEqual(await windows({ [`HKCU${DESK}\\MuiCached|MachinePreferredUILanguages`]: "ja-JP" }), { id: "ja", sure: true });
  // As a service on a PC that was set up in English: the person counts, not the account of the system.
  const service = { [`HKCU${DESK}|PreferredUILanguages`]: "en-US", [MUI + "|PreferredUILanguages"]: "en-US", [WHO]: "S-1-5-21-1" };
  const there = { ...service, "HKU\\S-1-5-21-1\\Control Panel\\International|LocaleName": "ko-KR", [`HKU\\S-1-5-21-1${DESK}|PreferredUILanguages`]: "ko-KR" };
  for (const [account, env] of [["SYSTEM", {}], ["PC$", {}], ["Système", { USERPROFILE: "C:\\WINDOWS\\system32\\config\\systemprofile" }], ["x", { USERPROFILE: "C:\\WINDOWS\\ServiceProfiles\\LocalService" }]]) {
    assert.deepEqual(await windows(there, account, env), { id: "ko", sure: true });
    assert.deepEqual(await windows(service, account, env), { id: "en", sure: false }); // nobody signed in
  }
  const number = { "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\Language|InstallLanguage": "0412", installed: "\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\MUI\\UILanguages\\en-US\r\n    LCID    REG_DWORD    0x409\r\n\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\MUI\\UILanguages\\ko-KR\r\n    LCID    REG_DWORD    0x412\r\n" };
  assert.deepEqual(await windows(number), { id: "ko", sure: true });
  assert.deepEqual(await windows({}), { id: "en", sure: false });
});

test("Mac", async () => {
  const mac = (account, said) => readOsLanguage({ system: "mac", account, env: {}, file: async () => "", ask: async (file, args) => said[file === "stat" ? "stat" : args[1]] ?? "" });
  const list = (...tags) => `(\n${tags.map((tag) => `    ${tag.includes("-") ? `"${tag}"` : tag}`).join(",\n")}\n)\n`;
  assert.deepEqual(await mac("me", { "-g": list("zh-Hant-TW", "en-TW") }), { id: "zh-TW", sure: true });
  assert.deepEqual(await mac("me", { "-g": list("ko") }), { id: "ko", sure: true });
  const both = { "/Library/Preferences/.GlobalPreferences": list("en-US"), "/Users/kim/Library/Preferences/.GlobalPreferences": list("ko-KR") };
  assert.deepEqual(await mac("root", { ...both, stat: "kim\n" }), { id: "ko", sure: true });
  assert.deepEqual(await mac("root", { ...both, stat: "root\n" }), { id: "en", sure: false });
});

test("Linux", async () => {
  const linux = async (env, files = {}) => (await readOsLanguage({ system: "linux", account: "root", env, ask: async () => "", file: async (at) => files[at] ?? "" })).id;
  assert.equal(await linux({ LANG: "ko_KR.UTF-8" }), "ko");
  assert.equal(await linux({ LANG: "en_US.UTF-8", LC_ALL: "pt_PT.UTF-8" }), "pt-PT");
  assert.equal(await linux({ LANG: "C.UTF-8" }, { "/etc/locale.conf": "LANG=zh_TW.UTF-8\n" }), "zh-TW");
  assert.equal(await linux({}, { "/etc/default/locale": "#  File\nLANG=\"ja_JP.UTF-8\"\n" }), "ja");
  assert.equal(await linux({ LANG: "POSIX" }), "en");
});

test("names of languages", () => {
  const same = { "zh-CN": "zh-CN", "zh-Hans-HK": "zh-CN", "zh_SG": "zh-CN", zh: "zh-CN", "zh-HK": "zh-TW", "zh-Hant": "zh-TW", "zh-MO": "zh-TW", "pt-BR": "pt-BR", pt: "pt-BR", "pt-PT": "pt-PT", "pt_AO.UTF-8": "pt-PT", "nb-NO": "nb", "nn-NO": "nb", "no_NO": "nb", "tl-PH": "fil", "fil-PH": "fil", "iw-IL": "he", "sr-Latn-RS": "sr", "ca_ES@valencia": "ca", "en-GB": "en", "is-IS": undefined, "gsw-CH": undefined };
  for (const [tag, id] of Object.entries(same)) assert.equal(languageOf(tag), id, tag);
});
