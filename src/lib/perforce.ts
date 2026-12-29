import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { sleep } from "./cancel";
import type { Job } from "./types";
import { checkAddress, text } from "./validate";

const WAIT = 2 * 60 * 1000; // for Perforce to answer after its service was started

// Accepts "host:1666", "ssl:host:1666" or just "1666".
export function answers(address: string) {
  const parts = address.split(":");
  const port = Number(parts.pop());
  const host = parts.pop() || "localhost";
  return new Promise<boolean>((done) => {
    if (!Number.isInteger(port) || port < 1 || port > 65535) return done(false);
    const socket = net.connect({ host, port, timeout: 5000 });
    const end = (ok: boolean) => {
      socket.destroy();
      done(ok);
    };
    socket.once("connect", () => end(true)).once("error", () => end(false)).once("timeout", () => end(false));
  });
}

export async function waitForAnswer(address: string) {
  for (const end = Date.now() + WAIT; Date.now() < end; await sleep(2000)) {
    if (await answers(address)) return;
  }
  throw new Error(`퍼포스를 켰지만 응답하지 않습니다: ${address}`);
}

export async function testAddress(value: unknown): Promise<string> {
  const address = text(value);
  if (!address) throw new Error("서버 주소를 입력하세요.");
  checkAddress(address);
  if (!(await answers(address))) throw new Error("응답이 없습니다. 주소가 맞는지, 퍼포스가 켜져 있는지 확인하세요.");
  return "정상입니다. 이 주소가 응답합니다.";
}

// Before Perforce is switched off for nothing.
export async function checkPerforce(job: Job) {
  if (!job.service || !job.time) throw new Error("퍼포스 설정을 다시 저장하세요. 빠진 칸이 있습니다.");
  if (job.method === "checkpoint" && !existsSync(job.program)) throw new Error(`퍼포스 서버 프로그램이 없습니다: ${job.program}`);
  if (!existsSync(path.join(job.source, "db.user"))) throw new Error("퍼포스 서버 데이터 폴더가 아닙니다 (db.user 없음).");
  if (!(await answers(job.address))) throw new Error(`퍼포스 서버가 응답하지 않습니다: ${job.address}`);
}
