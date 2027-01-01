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
  Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error("폴더가 응답하지 않음")), 8000))]);

const isFolder = (p: string) => fs.stat(p).then((s) => s.isDirectory(), (e: NodeJS.ErrnoException) => {
  if (e.code === "ENOENT") return null; // not there
  throw new Error(`열 수 없음. (${e.code})`);
});

// Started with the PC the program runs as the system, which has no screen to open a window on.
export const canOpen = () => (windows ? os.userInfo().username.toUpperCase() !== "SYSTEM" : !isRoot() && (system === "mac" || !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY)));

// Shows the folder in a window (Explorer, Finder) on this PC; for a file, its folder with the file selected.
export async function openFolder(value: unknown, use: PathUse) {
  const p = folder(value, isFile(use) ? "파일 위치" : "폴더");
  const found = await within(isFolder(p));
  if (found === null) throw new Error(isFile(use) ? "파일이 없음" : "폴더 없음");
  if (found === isFile(use)) throw new Error(isFile(use) ? "파일이 아니라 폴더" : "폴더가 아니라 파일");
  if (!canOpen()) throw new Error(`자동 시작된 프로그램은 폴더 창을 띄울 수 없음. 설정된 폴더: ${p}`);
  // Quoted by hand: Explorer reads a bare comma as the end of the path. A path cannot hold a quote, folder() refuses it.
  await new Promise<void>((done, no) => {
    const child = windows ? spawn("explorer.exe", [`${isFile(use) ? "/select," : ""}"${p}"`], { windowsVerbatimArguments: true, detached: true, stdio: "ignore" })
      : system === "mac" ? spawn("open", isFile(use) ? ["-R", p] : [p], { detached: true, stdio: "ignore" })
      : spawn("xdg-open", [isFile(use) ? path.dirname(p) : p], { detached: true, stdio: "ignore" });
    child.once("spawn", done).once("error", () => no(new Error("폴더 창을 열지 못함")));
    child.unref();
  });
  return "폴더 창 열림";
}

// Makes the folder that was typed for something to be saved in, with all above it. Gives back why not, in words: that keeps nothing from being saved.
export async function makeReady(dest: string): Promise<string | undefined> {
  if (!path.isAbsolute(dest)) return;
  try {
    const found = await within(isFolder(dest));
    if (found) return;
    if (found === false) return `폴더가 아니라 파일: ${dest}`;
    if (!(await within(isFolder(diskOf(dest))))) return `드라이브나 공유 폴더를 찾을 수 없음: ${dest}`;
    await within(fs.mkdir(dest, { recursive: true }));
  } catch (e) {
    return `폴더를 만들 수 없음: ${dest} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})`;
  }
}

export const EMPTY_FOLDER = "폴더가 비어 있음"; // worth knowing, and no fault
export const TO_COME = "새로 만들 예정"; // not there yet
// Only looks: nothing is written.
export async function testPath(value: unknown, use: PathUse): Promise<string> {
  const p = folder(value, isFile(use) ? "파일 위치" : "폴더");
  return within((async () => {
    const found = await isFolder(p);
    if (isFile(use)) {
      if (found === null) throw new Error("파일이 없음");
      if (found) throw new Error("파일이 아니라 폴더");
      if (windows && use === "program" && !/\.exe$/i.test(p)) throw new Error("실행 파일(.exe)이 아님");
      if ((use === "p4d" || use === "svnadmin") && fold(path.basename(p)) !== exe(use)) throw new Error(`${exe(use)} 파일이 아님`);
      const file = await fs.open(p, "r").catch((e: NodeJS.ErrnoException) => {
        throw new Error(`파일을 읽을 수 없음. (${e.code})`);
      });
      await file.close();
      return "정상";
    }
    if (found === false) throw new Error("폴더가 아니라 파일");
    if (use === "folder") {
      if (found === null) throw new Error("폴더가 없음");
      const items = await fs.readdir(p).catch((e: NodeJS.ErrnoException) => {
        throw new Error(`폴더를 읽을 수 없음. (${e.code})`);
      });
      if (!items.length) return EMPTY_FOLDER;
      return "정상";
    }
    if (use === "svn") {
      if (found === null) throw new Error("폴더가 없음");
      const { repos } = await findRepos(p).catch((e: NodeJS.ErrnoException) => {
        throw new Error(`폴더를 읽을 수 없음. (${e.code})`);
      });
      if (!repos.length) throw new Error("폴더는 열리지만 안에 SVN 저장소가 없음");
      return "정상";
    }
    if (use === "perforce") {
      if (found === null) throw new Error("폴더가 없음");
      if ((await isFolder(path.join(p, "db.user"))) === null) throw new Error("폴더는 열리지만 안에 db.user 파일이 없음");
      return "정상";
    }
    if (use === "gitea") {
      if (found === null) throw new Error("폴더가 없음");
      const items = await fs.readdir(p).catch((e: NodeJS.ErrnoException) => {
        throw new Error(`폴더를 읽을 수 없음. (${e.code})`);
      });
      const missing = ["custom", "data"].filter((name) => !items.some((i) => i.toLowerCase() === name));
      if (missing.length) throw new Error(`폴더는 열리지만 안에 ${missing.join(", ")} 폴더가 없음`);
      return "정상";
    }
    // Only told by the test: the backups would end up in the middle of the project, and in its next commit.
    if (use === "save" && found) for (const [mark, name] of [[".git", "깃"], [".svn", "SVN"]]) {
      if (await fs.stat(path.join(p, mark)).then(() => true, () => false)) throw new Error(`${name} 프로젝트 폴더. 백업 파일이 프로젝트에 섞이므로 다른 폴더 필요`);
    }
    if (found === null) {
      if (!(await isFolder(diskOf(p)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
      return TO_COME;
    }
    return "정상";
  })());
}
