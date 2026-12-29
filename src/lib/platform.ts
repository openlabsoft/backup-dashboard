import { existsSync } from "node:fs";
import type { System } from "./types";

// What this PC runs. The program was made on Windows; what works in another way elsewhere asks here.
export const system: System = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "linux";
export const windows = system === "windows";

// The name of a program on the disk: p4d.exe, elsewhere only p4d.
export const exe = (name: string) => (windows ? `${name}.exe` : name);

// Two names are the same file when this is the same. Windows and the Mac do not tell capital letters apart, and the Mac can write one Korean letter in two ways.
export const fold = (name: string) => (system === "linux" ? name : (windows ? name : name.normalize("NFC")).toLowerCase());

// The disk a path is on. A disk that is not plugged in must not be mistaken for a new folder: the backup would go to the disk of the system.
export function diskOf(p: string) {
  if (windows) return /^([a-z]:\\|\\\\[^\\]+\\[^\\]+\\?)/i.exec(p)?.[0] ?? p;
  return /^(\/Volumes\/[^/]+|\/mnt\/[^/]+|\/media\/[^/]+\/[^/]+|\/run\/media\/[^/]+\/[^/]+)/.exec(p)?.[0] ?? "/";
}
export const diskThere = (p: string) => existsSync(diskOf(p));

export const isRoot = () => process.getuid?.() === 0;
