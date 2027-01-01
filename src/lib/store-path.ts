import fs from "node:fs/promises";
import path from "node:path";
import { folderPath } from "./folder-name";
import type { Job } from "./types";

// Check each component before descending. Never follow a junction inside a store.
export async function storePath(root: string, sub: string, parents = false) {
  if (!path.isAbsolute(root) || folderPath(sub) !== sub) throw new Error("잘못된 폴더 이름");
  const top = await fs.realpath(root);
  let at = top;
  const parts = sub.split("/");
  for (const [i, part] of parts.entries()) {
    const next = path.join(at, part);
    const matches = (await fs.readdir(at)).filter((n) => n.normalize("NFC").toUpperCase() === part.toUpperCase());
    if (!matches.length) {
      // An alias (for example a Windows short name) must not bypass the directory listing.
      if (await fs.lstat(next).catch((e) => { if (e.code !== "ENOENT") throw e; })) throw new Error("이미 사용 중인 폴더");
      if (!parents || i === parts.length - 1) return false;
      await fs.mkdir(next);
    } else if (matches.length > 1 || path.relative(matches[0].normalize("NFC"), part)) throw new Error("이미 사용 중인 폴더");
    const stat = await fs.lstat(next);
    if (stat.isSymbolicLink() || !stat.isDirectory() || path.relative(next, await fs.realpath(next))) throw new Error("이미 사용 중인 폴더");
    at = next;
  }
  return true;
}

export async function checkNested({ dest, depot, drive }: Job) {
  if (!drive && depot?.sub.includes("/")) {
    const root = path.resolve(dest, ...depot.sub.split("/").map(() => ".."));
    await storePath(root, depot.sub);
  }
}
