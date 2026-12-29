import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { diskOf, exe, fold, isRoot, system, windows } from "./platform";
import type { PathUse } from "./types";
import { findRepos } from "./svn";
import { folder } from "./validate";

const isFile = (use: PathUse) => use === "program" || use === "p4d" || use === "svnadmin" || use === "file";

const within = <T>(work: Promise<T>) =>
  Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error("폴더가 응답하지 않습니다.")), 8000))]);

const isFolder = (p: string) => fs.stat(p).then((s) => s.isDirectory(), (e: NodeJS.ErrnoException) => {
  if (e.code === "ENOENT") return null; // not there
  throw new Error(`열 수 없습니다. (${e.code})`);
});

// Started with the PC the program runs as the system, which has no screen to open a window on.
export const canOpen = () => (windows ? os.userInfo().username.toUpperCase() !== "SYSTEM" : !isRoot() && (system === "mac" || !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY)));

// Shows the folder in a window (Explorer, Finder) on this PC; for a file, its folder with the file selected.
export async function openFolder(value: unknown, use: PathUse) {
  const p = folder(value, isFile(use) ? "파일 위치" : "폴더");
  const found = await within(isFolder(p));
  if (found === null) throw new Error(isFile(use) ? "파일이 없습니다." : "폴더가 아직 없습니다.");
  if (found === isFile(use)) throw new Error(isFile(use) ? "파일이 아니라 폴더입니다." : "폴더가 아니라 파일입니다.");
  if (!canOpen()) throw new Error(`자동 시작으로 켜진 프로그램은 폴더 창을 띄울 수 없습니다. 이 폴더로 설정돼 있어요: ${p}`);
  // Quoted by hand: Explorer reads a bare comma as the end of the path. A path cannot hold a quote, folder() refuses it.
  await new Promise<void>((done, no) => {
    const child = windows ? spawn("explorer.exe", [`${isFile(use) ? "/select," : ""}"${p}"`], { windowsVerbatimArguments: true, detached: true, stdio: "ignore" })
      : system === "mac" ? spawn("open", isFile(use) ? ["-R", p] : [p], { detached: true, stdio: "ignore" })
      : spawn("xdg-open", [isFile(use) ? path.dirname(p) : p], { detached: true, stdio: "ignore" });
    child.once("spawn", done).once("error", () => no(new Error("폴더 창을 열지 못했습니다.")));
    child.unref();
  });
  return "폴더 창을 열었습니다.";
}

// Only looks: nothing is written.
export async function testPath(value: unknown, use: PathUse): Promise<string> {
  const p = folder(value, isFile(use) ? "파일 위치" : "폴더");
  return within((async () => {
    const found = await isFolder(p);
    if (isFile(use)) {
      if (found === null) throw new Error("파일이 없습니다.");
      if (found) throw new Error("파일이 아니라 폴더입니다.");
      if (windows && use === "program" && !/\.exe$/i.test(p)) throw new Error("실행 파일(.exe)이 아닙니다.");
      if ((use === "p4d" || use === "svnadmin") && fold(path.basename(p)) !== exe(use)) throw new Error(`${exe(use)} 파일이 아닙니다.`);
      const file = await fs.open(p, "r").catch((e: NodeJS.ErrnoException) => {
        throw new Error(`파일을 읽을 수 없습니다. (${e.code})`);
      });
      await file.close();
      return "정상입니다. 파일이 있고 읽을 수 있습니다.";
    }
    if (found === false) throw new Error("폴더가 아니라 파일입니다.");
    if (use === "folder") {
      if (found === null) throw new Error("폴더가 없습니다.");
      const items = await fs.readdir(p).catch((e: NodeJS.ErrnoException) => {
        throw new Error(`폴더를 읽을 수 없습니다. (${e.code})`);
      });
      if (!items.length) throw new Error("폴더가 비어 있습니다.");
      return "정상입니다. 폴더를 읽을 수 있습니다.";
    }
    if (use === "svn") {
      if (found === null) throw new Error("폴더가 없습니다.");
      const { repos } = await findRepos(p).catch((e: NodeJS.ErrnoException) => {
        throw new Error(`폴더를 읽을 수 없습니다. (${e.code})`);
      });
      if (!repos.length) throw new Error("폴더는 열리지만 안에 SVN 저장소가 없습니다.");
      return `정상입니다. SVN 저장소가 ${repos.length}개 있습니다.`;
    }
    if (use === "perforce") {
      if (found === null) throw new Error("폴더가 없습니다.");
      if ((await isFolder(path.join(p, "db.user"))) === null) throw new Error("폴더는 열리지만 안에 db.user 파일이 없습니다.");
      return "정상입니다. db.user 파일이 있습니다.";
    }
    if (use === "gitea") {
      if (found === null) throw new Error("폴더가 없습니다.");
      const items = await fs.readdir(p).catch((e: NodeJS.ErrnoException) => {
        throw new Error(`폴더를 읽을 수 없습니다. (${e.code})`);
      });
      const missing = ["custom", "data"].filter((name) => !items.some((i) => i.toLowerCase() === name));
      if (missing.length) throw new Error(`폴더는 열리지만 안에 ${missing.join(", ")} 폴더가 없습니다.`);
      return "정상입니다. custom, data 폴더가 있습니다.";
    }
    // Only told by the test: the backups would end up in the middle of the project, and in its next commit.
    if (use === "save" && found) for (const [mark, name] of [[".git", "깃"], [".svn", "SVN"]]) {
      if (await fs.stat(path.join(p, mark)).then(() => true, () => false)) throw new Error(`${name} 프로젝트 폴더입니다. 백업 파일이 프로젝트에 섞이니 다른 폴더를 고르세요.`);
    }
    if (found === null) {
      if (!(await isFolder(diskOf(p)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없습니다.");
      return "아직 없는 폴더입니다. 첫 백업 때 만듭니다.";
    }
    return "정상입니다. 폴더가 있습니다.";
  })());
}
