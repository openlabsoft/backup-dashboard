import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { addAct, update } from "./store";

// Starting with the PC, by the Task Scheduler: autostart.ps1 does it, here it is asked.
const TASK = "\\Backup dashboard";
const run = (file: string, args: string[], timeout: number) =>
  new Promise<{ code: number; output: string }>((done) => {
    execFile(file, args, { windowsHide: true, timeout, encoding: "buffer" }, (e, out, err) => done({ code: e ? (typeof e.code === "number" ? e.code : -1) : 0, output: new TextDecoder("euc-kr").decode(Buffer.concat([out, err])) }));
  });

export async function autostart() {
  const { code, output } = await run("schtasks.exe", ["/query", "/tn", TASK], 15000);
  return code === 0 || /access is denied|액세스가 거부/i.test(output); // there, but made before everyone was allowed to see it
}

let busy = false;
export async function setAutostart(on: boolean) {
  if (busy) throw new Error("윈도우가 띄운 허용 창에 먼저 답하세요. 안 보이면 작업 표시줄에서 깜빡이는 방패 모양을 누르세요.");
  busy = true;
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
