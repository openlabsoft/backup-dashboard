import { warn } from "./log";
import { type ChildProcessByStdio, execFile, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import type { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Cancelled, check, count, runName, signal } from "./cancel";

export type Result = { code: number; output: string };

// Only during a backup: looking whether something is there fails all the time. Up to 7 robocopy is content.
function told(file: string, code: number, output: string) {
  if (code && runName() && !(/robocopy/i.test(file) && code > 0 && code < 8)) warn(`${file} ended with ${code}: ${output.slice(-1000)}`);
}

export const exec = (file: string, args: string[], options: { cwd?: string; timeout?: number; uid?: number; gid?: number; env?: NodeJS.ProcessEnv; input?: string; windowsVerbatimArguments?: boolean } = {}) =>
  new Promise<Result>((done, no) => {
    check();
    const { input, ...rest } = options;
    const stop = signal();
    const kill = () => child.kill();
    const child = execFile(file, args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...rest }, (error, out, err) => {
      stop?.removeEventListener("abort", kill);
      if (stop?.aborted) return no(new Cancelled()); // only now has the program really ended
      const code = error ? (typeof error.code === "number" ? error.code : -1) : 0;
      const output = `${out}${err}`.trim() || (code === -1 ? String(error?.message) : "");
      told(file, code, output);
      done({ code, output });
    });
    stop?.addEventListener("abort", kill, { once: true });
    if (input !== undefined) child.stdin?.on("error", () => {}).end(input); // it may have ended without reading it
  });

// What the program prints goes to a file, through `change` when given; without it, how much has come is counted, of `total` if that is known. The output in the answer is only its messages.
export async function stream(file: string, args: string[], target: string, change?: Transform | Transform[], total?: number, { input, env }: { input?: string; env?: NodeJS.ProcessEnv } = {}): Promise<Result> {
  check();
  const stop = signal();
  const child = spawn(file, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], ...(env && { env }) }) as ChildProcessByStdio<Writable, Readable, Readable>;
  child.stdin.on("error", () => {}).end(input ?? "");
  let output = "";
  child.stderr.setEncoding("utf8").on("data", (text: string) => { output = (output + text).slice(-4000); });
  const ended = new Promise<number>((done) => child.once("error", (e) => { output = e.message; done(-1); }).once("close", (code) => done(code ?? -1)));
  const out = createWriteStream(target);
  const watch = change && !Array.isArray(change) ? undefined : setInterval(() => count(out.bytesWritten, total), 1000);
  const options = stop ? { signal: stop } : {};
  try {
    await (change ? pipeline([child.stdout, ...[change].flat(), out], options) : pipeline(child.stdout, out, options));
  } catch (e) {
    child.kill();
    await ended;
    check();
    throw e;
  } finally {
    clearInterval(watch);
  }
  const code = await ended;
  told(file, code, output);
  return { code, output };
}

export class NoSpace extends Error {}
