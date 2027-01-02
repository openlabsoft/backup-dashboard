import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run } from "./autostart";
import { windows } from "./platform";
import { addAct, update } from "./store";

// The firewall of Windows, in front of the port of the dashboard: firewall.ps1 looks at it and opens it, here it is asked. Another firewall is not seen.
// port: another one than that of the dashboard, which is only looked at. far: the port for phones alone, to which they come from the internet.
async function ask(what: "look" | "open", timeout: number, far?: number, port?: number): Promise<string> {
  const file = path.join(os.tmpdir(), `backup-dashboard-${randomUUID()}.json`);
  try {
    await run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(process.cwd(), "firewall.ps1"), "-Do", what, "-Port", String(far ?? port ?? process.env.PORT), ...(far ? ["-Far"] : []), "-Node", process.execPath, "-Say", file], timeout);
    return await fs.readFile(file, "utf8").then((t) => String((JSON.parse(t) as { is: string }).is), () => "");
  } finally {
    await fs.rm(file, { force: true }).catch(() => {});
  }
}

// null: not known, which is always so elsewhere than on Windows.
export async function firewall(far?: number, port?: number): Promise<boolean | null> {
  const is = windows ? await ask("look", 30000, far, port) : "";
  return is === "open" ? true : is === "closed" ? false : null;
}

let busy = false;
export async function openFirewall(far?: number) {
  if (!windows) throw new Error("윈도우에서만 사용 가능");
  if (busy) throw new Error("윈도우 허용 창이 이미 떠 있음. 안 보이면 작업 표시줄에서 깜빡이는 방패 모양에 있음");
  busy = true;
  try {
    const is = await ask("open", 5 * 60 * 1000, far);
    if (is === "refused") throw new Error("윈도우 허용 창에서 허용하지 않아 열지 않음");
    if (is === "closed") throw new Error("열었지만 다른 규칙이 막고 있음. 회사에서 관리하는 방화벽일 수 있음");
    if (is !== "open") throw new Error(is ? `방화벽을 열지 못함. ${is.replace(/^failed: /, "")}` : "윈도우 허용 창의 답을 받지 못함");
    await update((d) => addAct(d, null, `방화벽 ${far ?? process.env.PORT} 포트 열기`));
  } finally {
    busy = false;
  }
}
