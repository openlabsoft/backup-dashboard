import { Readable } from "node:stream";
import { FIXED } from "./fixed";
import { createHash, createHmac } from "node:crypto";
import { check, Cancelled, signal } from "./cancel";
import { NoSpace } from "./exec";
import { cloudName } from "./steps";
import type { Room, S3 } from "./types";
import { send } from "./upload-speed";

// What comes from there on, also from a place that sends all of it anyway.
export function onward(r: Response, from: number): Readable {
  const all = Readable.fromWeb(r.body as never);
  if (!from || r.status === 206) return all;
  return Readable.from((async function* () { let left = from; for await (const chunk of all as AsyncIterable<Buffer>) { if (left < chunk.length) yield chunk.subarray(left); left = Math.max(0, left - chunk.length); } })(), { objectMode: false });
}

// What every place that keeps files in a bucket can do. The rest of the program knows only this.
export type Found = { key: string; size: number; etag: string };
export type Near = { name: string; folder: boolean; size: number | null; at?: string };
export type Talk = {
  near: (prefix: string, most?: number) => Promise<Near[]>; // what is in a folder, and only there; for the explorer. most: it stops once there are so many
  page: (prefix: string, marker: string, most: number) => Promise<{ found: Found[]; next: string }>;
  get: (key: string) => Promise<string>;
  open: (key: string, from?: number) => Promise<Response>; // a big one, read as it comes; from: where to begin
  head: (key: string) => Promise<{ sum?: string; etag: string }>; // sum: the sha256 that was sent along with it
  put: (key: string, body: Buffer, sum?: string) => Promise<string>; // gives back the etag, as all of these do that make a file
  remove: (key: string) => Promise<void>;
  copy: (from: string, to: string) => Promise<string>; // inside the storage, so nothing has to be sent again
  begin: (key: string, sum: string, size: number) => Promise<string>; // a big one, in parts
  part: (key: string, id: string, n: number, body: Buffer) => Promise<string>;
  finish: (key: string, id: string, parts: string[], sum: string) => Promise<string>;
  forget: (key: string, id: string) => Promise<void>;
  // Only where folders are real, and files have a checksum of a known kind for an etag.
  tree?: (key: string) => Promise<void>; // removes a folder with all that is in it
  room?: () => Promise<Room>; // only where one signs in
  mark?: (file: string) => Promise<string>; // the etag that a file on this PC would get
};

export const PATIENCE = Number(process.env.BACKUP_PATIENCE_MS) || FIXED.stuck; // without any progress
export const LONG = FIXED.reading; // for reading a whole backup
const TEST = process.env.BACKUP_S3_ENDPOINT; // another server, for tests

// Amazon S3, and those that understand the same requests. Only what all of them know is used: the old way of listing, and no copying in parts.
const ENDPOINT: Record<Exclude<S3["kind"], "azure" | "onedrive" | "dropbox">, (region: string) => string> = {
  aws: (region) => `s3.${region}.amazonaws.com`,
  naver: (region) => `${region.slice(0, 2)}.object.${region === "jp-standard" ? "ncpstorage" : "ncloudstorage"}.com`,
  b2: (region) => `s3.${region}.backblazeb2.com`,
  wasabi: (region) => `s3.${region}.wasabisys.com`,
  r2: (account) => `${account}.r2.cloudflarestorage.com`,
};

export class Later extends Error {} // worth trying again
export class Denied extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const mac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const escape = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const pathOf = (key: string) => key.split("/").map(escape).join("/");

function why(s3: S3, status: number, code: string): Error {
  const cloud = cloudName({ s3 });
  switch (code) {
    case "InvalidAccessKeyId": return new Denied(status, code, "액세스 키가 맞지 않음");
    case "SignatureDoesNotMatch": return new Denied(status, code, "비밀 키가 맞지 않음");
    case "NoSuchBucket": return new Denied(status, code, `버킷이 없음: ${s3.bucket}`);
    case "PermanentRedirect": case "AuthorizationHeaderMalformed": case "IllegalLocationConstraintException": return new Denied(status, code, "버킷이 있는 리전이 아님");
    case "RequestTimeTooSkewed": return new Denied(status, code, "이 PC의 시계가 맞지 않음. 윈도우 시간 맞춤 필요");
    case "QuotaExceeded": case "ServiceQuotaExceeded": return new NoSpace(`${cloud}의 용량이 모자람`);
    default: return status === 403 ? new Denied(status, code, "이 키로는 버킷을 쓸 권한이 없음") : new Denied(status, code, `${cloud}가 거절함. (${code || status})`);
  }
}

type Ask = { method?: string; key?: string; query?: Record<string, string>; headers?: Record<string, string>; body?: Buffer; timeout?: number };

// One request, signed the way Amazon wants it. What is in the body is part of the signature: what arrives damaged is refused.
async function ask(s3: S3, { method = "GET", key = "", query = {}, headers = {}, body, timeout = 60000 }: Ask = {}): Promise<Response> {
  check();
  // A name without dots can stand in front of Amazon's address, as it wants it for new buckets; the others take it behind.
  const front = !TEST && s3.kind === "aws" && !!s3.bucket && !s3.bucket.includes(".");
  const server = TEST ? new URL(TEST) : new URL(`https://${front ? `${s3.bucket}.` : ""}${ENDPOINT[s3.kind as "aws"](s3.region)}`);
  const at = `${front ? "" : `/${s3.bucket}`}${key || front ? `/${pathOf(key)}` : ""}`;
  const asked = Object.entries(query).map(([k, v]) => `${escape(k)}=${escape(v)}`).sort().join("&");
  const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const signed: Record<string, string> = { ...headers, host: server.host, "x-amz-content-sha256": sha256(body ?? ""), "x-amz-date": now };
  const names = Object.keys(signed).sort();
  const scope = `${now.slice(0, 8)}/${s3.kind === "r2" ? "auto" : s3.region}/s3/aws4_request`;
  const request = [method, at, asked, ...names.map((n) => `${n}:${signed[n].trim()}`), "", names.join(";"), signed["x-amz-content-sha256"]].join("\n");
  const pass = scope.split("/").reduce<string | Buffer>((k, part) => mac(k, part), `AWS4${s3.secretKey ?? ""}`);
  const signature = createHmac("sha256", pass).update(["AWS4-HMAC-SHA256", now, scope, sha256(request)].join("\n")).digest("hex");
  const rest = Object.fromEntries(Object.entries(signed).filter(([n]) => n !== "host")); // fetch writes that one itself
  const stop = signal();
  const cloud = cloudName({ s3 });
  const r = await send(`${server.origin}${at}${asked && `?${asked}`}`, {
    method, body, redirect: "manual", cache: "no-store",
    headers: { ...rest, authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKey}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` },
  }, timeout, stop).catch(() => {
    if (stop?.aborted) throw new Cancelled();
    throw new Later(`${cloud}에 연결할 수 없음. 인터넷 문제`);
  });
  if (r.ok) return r;
  const code = tag(await r.text().catch(() => ""), "Code") ?? (r.status === 301 ? "PermanentRedirect" : "");
  if (r.status === 408 || r.status === 429 || r.status >= 500 || ["SlowDown", "RequestTimeout", "BadDigest", "XAmzContentSHA256Mismatch"].includes(code)) throw new Later(`${cloud}가 응답하지 못함. (${code || r.status})`);
  throw why(s3, r.status, code);
}

export const plain = (text: string) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[name as "lt"]));
export const tag = (xml: string, name: string) => { const hit = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1]; return hit === undefined ? undefined : plain(hit); };
export const bare = (etag: string | null | undefined) => (etag ?? "").replace(/"/g, "");

// Some answers begin with "all is well" and tell of a problem further on.
async function xmlOf(s3: S3, r: Response) {
  const xml = await r.text().catch(() => { throw new Later(`${cloudName({ s3 })}의 응답이 중간에 끊김`); });
  if (/<Error>/.test(xml)) throw new Later(`${cloudName({ s3 })}가 응답하지 못함. (${tag(xml, "Code")})`);
  return xml;
}

// The names of the buckets there are. A key can be allowed to use a bucket without being allowed to see this.
export const bucketsS3 = async (s3: S3) => [...(await xmlOf(s3, await ask({ ...s3, bucket: "" }, { timeout: 20000 }))).matchAll(/<Bucket>([\s\S]*?)<\/Bucket>/g)].map(([, one]) => tag(one, "Name")!);

export const talkS3 = (s3: S3): Talk => ({
  async page(prefix, marker, most) {
    const xml = await xmlOf(s3, await ask(s3, { query: { prefix, "max-keys": String(most), "encoding-type": "url", ...(marker && { marker }) } }));
    const coded = /<EncodingType>url<\/EncodingType>/.test(xml);
    const name = (text: string) => (coded ? decodeURIComponent(text.replace(/\+/g, " ")) : text);
    const found = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, one]) => ({ key: name(tag(one, "Key")!), size: Number(tag(one, "Size")), etag: bare(tag(one, "ETag")) }));
    return { found, next: /<IsTruncated>true<\/IsTruncated>/i.test(xml) ? found.at(-1)?.key ?? "" : "" };
  },
  async near(prefix, most = Infinity) {
    const all: Near[] = [];
    for (let marker = "", any = false; ;) {
      const xml = await xmlOf(s3, await ask(s3, { query: { prefix, delimiter: "/", "max-keys": "1000", "encoding-type": "url", ...(marker && { marker }) } })), coded = /<EncodingType>url<\/EncodingType>/.test(xml);
      const name = (text: string) => (coded ? decodeURIComponent(text.replace(/\+/g, " ")) : text);
      const files = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, one]) => ({ key: name(tag(one, "Key")!), size: Number(tag(one, "Size")), at: tag(one, "LastModified") })), folders = [...xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)].map(([, one]) => name(tag(one, "Prefix")!));
      any ||= !!files.length || !!folders.length;
      all.push(...folders.map((key) => ({ name: key.slice(prefix.length, -1), folder: true, size: null })), ...files.filter((f) => f.key !== prefix).map((f) => ({ name: f.key.slice(prefix.length), folder: false, size: f.size, at: f.at })));
      if (!/<IsTruncated>true<\/IsTruncated>/i.test(xml) || all.length >= most) { if (!any) throw new Denied(404, "NoFolder", "폴더가 없음"); return all; }
      marker = name(tag(xml, "NextMarker") ?? "") || [...folders, ...files.map((f) => f.key)].sort().at(-1)!;
    }
  },
  get: async (key) => (await ask(s3, { key })).text().catch(() => { throw new Later(`${cloudName({ s3 })}의 응답이 중간에 끊김`); }),
  open: (key, from) => ask(s3, { key, timeout: LONG, ...(from && { headers: { range: `bytes=${from}-` } }) }),
  head: async (key) => { const { headers } = await ask(s3, { method: "HEAD", key }); return { sum: headers.get("x-amz-meta-sha256") ?? undefined, etag: bare(headers.get("etag")) }; },
  put: async (key, body, sum) => bare((await ask(s3, { method: "PUT", key, body, headers: { ...(sum && { "x-amz-meta-sha256": sum }) }, timeout: PATIENCE })).headers.get("etag")),
  remove: async (key) => void (await ask(s3, { method: "DELETE", key })),
  copy: async (from, to) => bare(tag(await xmlOf(s3, await ask(s3, { method: "PUT", key: to, headers: { "x-amz-copy-source": `/${s3.bucket}/${pathOf(from)}` }, timeout: PATIENCE })), "ETag")),
  begin: async (key, sum) => tag(await xmlOf(s3, await ask(s3, { method: "POST", key, query: { uploads: "" }, headers: { "x-amz-meta-sha256": sum } })), "UploadId") ?? "",
  part: async (key, id, n, body) => (await ask(s3, { method: "PUT", key, query: { partNumber: String(n), uploadId: id }, body, timeout: PATIENCE })).headers.get("etag") ?? "",
  async finish(key, id, parts, sum) {
    const body = Buffer.from(`<CompleteMultipartUpload>${parts.map((etag, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${etag}</ETag></Part>`).join("")}</CompleteMultipartUpload>`);
    try {
      return bare(tag(await xmlOf(s3, await ask(s3, { method: "POST", key, query: { uploadId: id }, body, timeout: PATIENCE })), "ETag"));
    } catch (e) {
      // It was put together already, only the answer was lost.
      const there = e instanceof Denied && e.code === "NoSuchUpload" ? await this.head(key).catch(() => undefined) : undefined;
      if (there?.sum === sum) return there.etag;
      throw e;
    }
  },
  forget: async (key, id) => void (await ask(s3, { method: "DELETE", key, query: { uploadId: id } })),
});
