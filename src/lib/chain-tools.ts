import { readFileSync } from "node:fs";
import path from "node:path";

// What lies in a backup that holds only what changed, so that it can be restored without this program. In files of their own, as people read and run them. See work/changed-only.md.
const home = path.join(__dirname, "..", "..", "scripts", "restore");
const lines = (text: string) => text.replaceAll("\r\n", "\n");
export const toolsNow = (): [name: string, data: Buffer][] => ["restore.ps1", "restore.py", "restore.txt"].map((name) => {
  const text = lines(readFileSync(path.join(home, name), "utf8"));
  return [name, Buffer.from(name.endsWith(".py") ? text : text.replaceAll("\n", "\r\n"))]; // the others keep their mark at the front, or an older PowerShell reads Korean wrong
});
