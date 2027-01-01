import { createHash, createHmac, randomBytes } from "node:crypto";
import { Cancelled, check, signal, sleep } from "./cancel";
import { bare, Denied, Later, LONG, PATIENCE, plain, tag, type Near, type Talk } from "./s3";
import type { S3 } from "./types";
import { send } from "./upload-speed";

// Microsoft Azure keeps files in "containers" and has requests of its own.
const TEST = process.env.BACKUP_AZURE_ENDPOINT; // another server, for tests
const VERSION = "2021-08-06";
const NAME = "마이크로소프트 애저";

const md5 = (body: Buffer) => createHash("md5").update(body).digest("base64");
const pathOf = (key: string) => key.split("/").map((part) => encodeURIComponent(part).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join("/");

function why(s3: S3, status: number, code: string): Error {
  if (code === "AuthenticationFailed") return new Denied(status, code, "계정 키가 맞지 않음");
  if (code === "ContainerNotFound") return new Denied(status, code, `컨테이너가 없음: ${s3.bucket}`);
  if (status === 403) return new Denied(status, code, "이 키로는 컨테이너를 쓸 권한이 없음");
  return new Denied(status, code, `${NAME}가 거절함. (${code || status})`);
}

type Ask = { method?: string; key?: string; query?: Record<string, string>; headers?: Record<string, string>; body?: Buffer; timeout?: number };

// The place of a file, without what the signature adds.
const placeOf = (s3: S3, key: string) => `${TEST ? `/${s3.accessKey}` : ""}${s3.bucket || !TEST ? `/${s3.bucket}` : ""}${key && `/${pathOf(key)}`}`;
const server = (s3: S3) => TEST ?? `https://${s3.accessKey}.blob.core.windows.net`;

// One request, signed with the key of the account. The body goes with its checksum: what arrives damaged is refused.
async function ask(s3: S3, { method = "GET", key = "", query = {}, headers = {}, body, timeout = 60000 }: Ask): Promise<Response> {
  check();
  const at = placeOf(s3, key);
  const own: Record<string, string> = { ...headers, "x-ms-date": new Date().toUTCString(), "x-ms-version": VERSION };
  const sum = body?.length ? md5(body) : "";
  const type = body ? "application/octet-stream" : "";
  const lines = [method, "", "", body?.length || "", sum, type, "", "", "", "", "", "",
    ...Object.keys(own).sort().map((n) => `${n}:${own[n].trim()}`),
    `/${s3.accessKey}${at}`, ...Object.keys(query).sort().map((n) => `${n}:${query[n]}`)];
  const signature = createHmac("sha256", Buffer.from(s3.secretKey ?? "", "base64")).update(lines.join("\n")).digest("base64");
  const stop = signal();
  const asked = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const r = await send(`${server(s3)}${at}${asked && `?${asked}`}`, {
    method, body, redirect: "manual", cache: "no-store",
    headers: { ...own, ...(sum && { "content-md5": sum }), ...(type && { "content-type": type }), authorization: `SharedKey ${s3.accessKey}:${signature}` },
  }, timeout, stop).catch(() => {
    if (stop?.aborted) throw new Cancelled();
    throw new Later(`${NAME}에 연결할 수 없음. 인터넷 또는 저장소 계정 이름 문제`);
  });
  if (r.ok) return r;
  const code = r.headers.get("x-ms-error-code") ?? tag(await r.text().catch(() => ""), "Code") ?? "";
  if (r.status === 408 || r.status === 429 || r.status >= 500 || code === "Md5Mismatch") throw new Later(`${NAME}가 응답하지 못함. (${code || r.status})`);
  throw why(s3, r.status, code);
}

const etagOf = (r: Response) => bare(r.headers.get("etag"));
const text = (r: Response) => r.text().catch(() => { throw new Later(`${NAME}의 응답이 중간에 끊김`); });
const block = (id: string, n: number) => Buffer.from(`${id}${String(n).padStart(6, "0")}`).toString("base64"); // all of the same length

export const bucketsAzure = async (s3: S3) => [...(await text(await ask({ ...s3, bucket: "" }, { query: { comp: "list" }, timeout: 20000 }))).matchAll(/<Container>([\s\S]*?)<\/Container>/g)].map(([, one]) => tag(one, "Name")!);

export const talkAzure = (s3: S3): Talk => ({
  async page(prefix, marker, most) {
    const xml = await text(await ask(s3, { query: { restype: "container", comp: "list", prefix, maxresults: String(most), ...(marker && { marker }) } }));
    const found = [...xml.matchAll(/<Blob>([\s\S]*?)<\/Blob>/g)].map(([, one]) => {
      const [, coded, name] = /<Name( Encoded="true")?>([\s\S]*?)<\/Name>/.exec(one)!;
      return { key: coded ? decodeURIComponent(plain(name)) : plain(name), size: Number(tag(one, "Content-Length")), etag: bare(tag(one, "Etag")) };
    });
    return { found, next: tag(xml, "NextMarker") ?? "" };
  },
  async near(prefix, most = Infinity) {
    const all: Near[] = [], nameOf = (one: string) => { const [, coded, name] = /<Name( Encoded="true")?>([\s\S]*?)<\/Name>/.exec(one)!; return coded ? decodeURIComponent(plain(name)) : plain(name); };
    for (let marker = "", any = false; ;) {
      const xml = await text(await ask(s3, { query: { restype: "container", comp: "list", prefix, delimiter: "/", maxresults: "1000", ...(marker && { marker }) } }));
      for (const [, one] of xml.matchAll(/<BlobPrefix>([\s\S]*?)<\/BlobPrefix>/g)) all.push({ name: nameOf(one).slice(prefix.length, -1), folder: true, size: null });
      for (const [, one] of xml.matchAll(/<Blob>([\s\S]*?)<\/Blob>/g)) { any = true; if (nameOf(one) !== prefix) all.push({ name: nameOf(one).slice(prefix.length), folder: false, size: Number(tag(one, "Content-Length")), at: tag(one, "Last-Modified") }); }
      if (!(marker = tag(xml, "NextMarker") ?? "") || all.length >= most) { if (!any && !all.length) throw new Denied(404, "NoFolder", "폴더가 없음"); return all; }
    }
  },
  get: async (key) => text(await ask(s3, { key })),
  open: (key, from) => ask(s3, { key, timeout: LONG, ...(from && { headers: { "x-ms-range": `bytes=${from}-` } }) }),
  head: async (key) => { const r = await ask(s3, { method: "HEAD", key }); return { sum: r.headers.get("x-ms-meta-sha256") ?? undefined, etag: etagOf(r) }; },
  put: async (key, body, sum) => etagOf(await ask(s3, { method: "PUT", key, body, headers: { "x-ms-blob-type": "BlockBlob", ...(sum && { "x-ms-meta-sha256": sum }) }, timeout: PATIENCE })),
  remove: async (key) => void (await ask(s3, { method: "DELETE", key })),
  async copy(from, to) {
    let r = await ask(s3, { method: "PUT", key: to, headers: { "x-ms-copy-source": `${server(s3)}${placeOf(s3, from)}` } });
    // Mostly done at once; a big one may take a while.
    for (const until = Date.now() + PATIENCE; r.headers.get("x-ms-copy-status") === "pending"; r = await ask(s3, { method: "HEAD", key: to })) {
      if (Date.now() > until) throw new Later(`${NAME}가 응답하지 못함. (copy)`);
      await sleep(1000);
    }
    if (r.headers.get("x-ms-copy-status") !== "success") throw new Later(`${NAME}가 응답하지 못함. (copy)`);
    return etagOf(r);
  },
  // The parts are only put together at the end; what was never put together Azure throws away by itself after a week.
  begin: async () => randomBytes(8).toString("hex"),
  part: async (key, id, n, body) => { await ask(s3, { method: "PUT", key, query: { comp: "block", blockid: block(id, n) }, body, timeout: PATIENCE }); return block(id, n); },
  finish: async (key, _, parts, sum) => etagOf(await ask(s3, { method: "PUT", key, query: { comp: "blocklist" }, headers: { "x-ms-meta-sha256": sum }, body: Buffer.from(`<?xml version="1.0" encoding="utf-8"?><BlockList>${parts.map((id) => `<Latest>${id}</Latest>`).join("")}</BlockList>`), timeout: PATIENCE })),
  forget: async () => {},
});
