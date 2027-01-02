import { sleep } from "./cancel";
import { ask, FILES, json, Later, patiently } from "./drive";
import type { Job } from "./types";

// A file for Google Drive that comes in parts and is never here as a whole. Google shows nothing of it before the last byte has come, and forgets one that is never ended by itself.
const PATIENCE = Number(process.env.BACKUP_PATIENCE_MS) || 3 * 60_000; // without any progress: somebody waits for it
const TIMEOUT = 2 * 60_000;
export type Made = { id: string; sha256Checksum?: string };
const way = (kind: string, id?: string) => `${FILES.replace("/drive/v3/", "/upload/drive/v3/")}${id ? `/${id}` : ""}?supportsAllDrives=true&fields=id,sha256Checksum&uploadType=${kind}`;
const method = (id?: string) => (id ? "PATCH" : "POST");

// id: of the file whose content it becomes; it stays the same file, and Google keeps what was in it among its versions. The kind of the file is left to Google, which looks at the content.
export async function beginPart(job: Job, meta: object, size: number, id?: string): Promise<string> {
  return patiently(async () => {
    const r = await ask(job, way("resumable", id), { method: method(id), headers: { "content-type": "application/json; charset=UTF-8", "x-upload-content-length": String(size) }, body: JSON.stringify(meta) });
    const session = r.headers.get("location");
    if (!session) throw new Later("구글이 올릴 곳을 알려 주지 않음");
    return session;
  }, PATIENCE);
}
// All of this part, however often the line breaks: then Google is asked how much it has. Gives back the file once it is whole.
export async function sendPart(job: Job, session: string, at: number, size: number, body: Buffer<ArrayBuffer>): Promise<Made | undefined> {
  const end = at + body.length;
  for (let from = at, asks = false, wait = 1000, until = Date.now() + PATIENCE; ;) {
    try {
      const rest = asks || from >= end ? Buffer.alloc(0) : body.subarray(from - at);
      const r = await ask(job, session, { method: "PUT", headers: { "content-range": rest.length ? `bytes ${from}-${end - 1}/${size}` : `bytes */${size}` }, body: rest }, TIMEOUT);
      if (r.status !== 308) return await json<Made>(r);
      const has = Number(/-(\d+)$/.exec(r.headers.get("range") ?? "")?.[1] ?? -1) + 1, goes = has > from || asks;
      if (has < at || has > end) throw new Error("구글 드라이브로 보내는 중 끊김");
      if (has > from) { until = Date.now() + PATIENCE; wait = 1000; }
      from = has;
      asks = false;
      if (from === end && end < size) return;
      if (!goes || from === end) throw new Later("구글 드라이브로 보내는 중 진행이 멈춤");
    } catch (e) {
      if (!(e instanceof Later) || Date.now() > until) throw e;
      asks = true;
      await sleep(wait);
      wait = Math.min(wait * 2, 20_000);
    }
  }
}
export const undoPart = (job: Job, session: string) => ask(job, session, { method: "DELETE" }, 10_000).then(() => {}, () => {}); // it answers with an error also when it did it
// A file with nothing in it.
export async function sendSmall(job: Job, meta: object, id?: string): Promise<Made> {
  const edge = "backup-dashboard-edge", body = Buffer.from(`--${edge}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${edge}\r\ncontent-type: application/octet-stream\r\n\r\n\r\n--${edge}--\r\n`);
  return patiently(async () => json<Made>(await ask(job, way("multipart", id), { method: method(id), headers: { "content-type": `multipart/related; boundary=${edge}` }, body })), PATIENCE);
}
// Google needs a moment to know it.
export async function sumAt(job: Job, { id, sha256Checksum }: Made): Promise<string | undefined> {
  for (let i = 0; i < 10 && !sha256Checksum; i++) {
    if (i) await sleep(2000);
    sha256Checksum = (await patiently(async () => json<Made>(await ask(job, `${FILES}/${id}?supportsAllDrives=true&fields=id,sha256Checksum`)), PATIENCE)).sha256Checksum;
  }
  return sha256Checksum;
}
