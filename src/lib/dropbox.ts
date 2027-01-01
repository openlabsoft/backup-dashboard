import { check, Cancelled, signal, sleep } from "./cancel";
import { keepAccount, knowsAccount } from "./cloud-accounts";
import { NoSpace } from "./exec";
import { Denied, Later, LONG, PATIENCE, type Found, type Near, type Talk } from "./s3";
import { forgetPass, passOf } from "./signin";
import { dropboxSum, sumOfBuffer, sumOfFile, type Sum } from "./sums";
import type { S3 } from "./types";
import { send } from "./upload-speed";

// Dropbox, which has real folders. A file is found by its path.
const TEST = process.env.BACKUP_DROPBOX_ENDPOINT; // another server, for tests
const API = `${TEST ?? "https://api.dropboxapi.com"}/2`;
const CONTENT = `${TEST ?? "https://content.dropboxapi.com"}/2`;
const NAME = "드롭박스";

type Entry = { ".tag"?: "file" | "folder" | "deleted"; name: string; path_lower: string; path_display?: string; size?: number; content_hash?: string; server_modified?: string };
const clean = (key: string) => key.replace(/\/+$/, "");
const at = (key: string) => (clean(key) ? `/${clean(key)}` : "");
// It goes in a header, which takes no other letters.
const plain = (value: object | null) => JSON.stringify(value).replace(/[\x7f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// With a body the question goes in a header, without in the body.
async function ask(s3: S3, what: string, args: object | null, { body, content = !!body, timeout = 60000, from }: { body?: Buffer; content?: boolean; timeout?: number; from?: number } = {}, again = true): Promise<Response> {
  check();
  const stop = signal();
  const r = await send(`${content ? CONTENT : API}/${what}`, {
    method: "POST", cache: "no-store", body: content ? body : JSON.stringify(args),
    headers: { authorization: `Bearer ${await passOf(s3)}`, ...(content ? { "dropbox-api-arg": plain(args), ...(body && { "content-type": "application/octet-stream" }), ...(from && { range: `bytes=${from}-` }) } : { "content-type": "application/json" }) },
  }, timeout, stop).catch(() => {
    if (stop?.aborted) throw new Cancelled();
    throw new Later(`${NAME}에 연결할 수 없음. 인터넷 문제`);
  });
  if (r.ok) return r;
  const said = await r.text().catch(() => "");
  const code = /"error_summary":\s*"([^"]*?)\/?\.*"/.exec(said)?.[1] ?? "";
  if (r.status === 401 && /missing_scope/.test(code)) throw new Denied(401, code, "드롭박스 앱 권한 부족. 앱의 Permissions에서 files.metadata.read, files.content.read, files.content.write를 켠 뒤 다시 연결 필요");
  if (r.status === 401 && again) {
    forgetPass(s3); // it ended early
    return ask(s3, what, args, { body, content, timeout, from }, false);
  }
  if (r.status === 429 || r.status >= 500 || /too_many_(write_operations|requests)/.test(code)) {
    await sleep(Math.min(Number(r.headers.get("retry-after")) || 0, 300) * 1000);
    throw new Later(`${NAME}가 응답하지 못함. (${code || r.status})`);
  }
  if (/insufficient_space/.test(code)) throw new NoSpace(`${NAME}의 용량이 모자람`);
  if (/disallowed_name|malformed_path/.test(code)) throw new Denied(400, code, `${NAME}가 받지 않는 파일 이름: ${JSON.stringify(args).match(/"path":"\/?([^"]*)/)?.[1] ?? ""}. 해결 방법은 압축 파일 하나로 올리기 또는 그 폴더 제외`);
  throw new Denied(/not_found/.test(code) ? 404 : r.status, `${code} ${/"correct_offset":\s*(\d+)/.exec(said)?.[1] ?? ""}`, r.status === 401 ? `${NAME}에 저장할 권한이 없음` : `${NAME}가 거절함. (${code || r.status})`);
}

const jsonOf = async <T>(r: Response) => (await r.json().catch(() => { throw new Later(`${NAME}의 응답이 중간에 끊김`); })) as T;
const missing = (e: unknown) => { if (e instanceof Denied && e.status === 404) return undefined; throw e; };

export async function dropFolder(s3: S3, key: string) {
  const entry = await ask(s3, "files/get_metadata", { path: at(key) }).then(jsonOf<Entry & { id: string }>).catch(missing);
  if (!entry) return;
  return { id: entry.id, folder: entry[".tag"] === "folder", rename: (name: string) => ask(s3, "files/move_v2", { from_path: entry.id, to_path: at([s3.prefix, name].filter(Boolean).join("/")), autorename: false }) };
}

export async function dropParent(s3: S3, key: string): Promise<void> {
  if (!key) return;
  const existing = await dropFolder(s3, key);
  if (existing?.folder) return;
  if (existing) throw new Error("이미 사용 중인 폴더");
  await dropParent(s3, key.split("/").slice(0, -1).join("/"));
  await ask(s3, "files/create_folder_v2", { path: at(key), autorename: false });
}

export function talkDropbox(s3: S3): Talk {
  const sessions = new Map<string, { at: number; sum: Sum; all?: string }>();
  const infoOf = async (key: string) => jsonOf<Entry>(await ask(s3, "files/get_metadata", { path: at(key) }));
  const same = (e: Entry, sum: string) => { if (e.content_hash !== sum) throw new Later("올린 파일이 원본과 다름"); return sum; };
  const commit = (key: string) => ({ path: at(key), mode: "overwrite", mute: true });

  // Not told along with the room: asked beside it, and only until it is known.
  const whose = async () => {
    if (knowsAccount(s3.secretKey)) return;
    const { email } = await jsonOf<{ email?: string }>(await ask(s3, "users/get_current_account", null));
    keepAccount(s3.secretKey, email);
  };

  return {
    async room() {
      const its = whose().catch((e) => { if (e instanceof Denied) keepAccount(s3.secretKey, undefined); });
      const { used, allocation: a } = await jsonOf<{ used: number; allocation: { allocated?: number; used?: number } }>(await ask(s3, "users/get_space_usage", null)); // a team shares its room
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([its, new Promise((done) => { timer = setTimeout(done, 5000); })]); // the room does not wait long for it
      clearTimeout(timer);
      return a.allocated ? { total: a.allocated, free: Math.max(0, a.allocated - (a.used ?? used)) } : { total: null, free: null };
    },
    async page(prefix, _, most) {
      if (most === 1) {
        await ask(s3, "files/list_folder", { path: "", limit: 1 }); // only whether it may be used
        return { found: [], next: "" };
      }
      if (prefix && !prefix.endsWith("/")) {
        const e = await infoOf(prefix).catch(missing);
        return { found: e?.content_hash ? [{ key: prefix, size: e.size ?? 0, etag: e.content_hash }] : [], next: "" };
      }
      const all: Entry[] = [];
      let r = await ask(s3, "files/list_folder", { path: at(prefix), recursive: true, limit: 2000 }).catch(missing);
      while (r) {
        const { entries, cursor, has_more } = await jsonOf<{ entries: Entry[]; cursor: string; has_more: boolean }>(r);
        all.push(...entries);
        r = has_more ? await ask(s3, "files/list_folder/continue", { cursor }) : undefined;
      }
      // Only the last part of a path is sure to be written as it was sent, so each folder tells its own name.
      const names = new Map(all.filter((e) => e[".tag"] === "folder").map((e) => [e.path_lower, e.name]));
      const deep = clean(prefix) ? clean(prefix).split("/").length : 0;
      const full = new Set(all.map((e) => e.path_lower.slice(0, e.path_lower.lastIndexOf("/"))));
      const found: Found[] = [];
      for (const e of all) {
        const low = e.path_lower.split("/").slice(1);
        if (low.length <= deep || (e[".tag"] === "folder" && full.has(e.path_lower))) continue; // the folder itself, or one that is not empty
        const shown = e.path_display?.split("/").slice(1) ?? low;
        const inside = low.slice(deep).map((part, i) => (deep + i === low.length - 1 ? e.name : names.get(`/${low.slice(0, deep + i + 1).join("/")}`) ?? shown[deep + i] ?? part));
        found.push(e[".tag"] === "folder" ? { key: `${prefix}${inside.join("/")}/`, size: 0, etag: "" } : { key: prefix + inside.join("/"), size: e.size ?? 0, etag: e.content_hash ?? "" });
      }
      return { found, next: "" };
    },
    async near(prefix, most = Infinity) {
      const all: Near[] = [];
      for (let r: Response | undefined = await ask(s3, "files/list_folder", { path: at(prefix), limit: 2000 }); r;) {
        const { entries, cursor, has_more }: { entries: Entry[]; cursor: string; has_more: boolean } = await jsonOf(r);
        all.push(...entries.filter((e) => e[".tag"] !== "deleted").map((e) => (e[".tag"] === "folder" ? { name: e.name, folder: true, size: null } : { name: e.name, folder: false, size: e.size ?? 0, at: e.server_modified })));
        r = has_more && all.length < most ? await ask(s3, "files/list_folder/continue", { cursor }) : undefined;
      }
      return all;
    },
    open: (key, from) => ask(s3, "files/download", { path: at(key) }, { content: true, timeout: LONG, from }),
    get: async (key) => (await ask(s3, "files/download", { path: at(key) }, { content: true })).text().catch(() => { throw new Later(`${NAME}의 응답이 중간에 끊김`); }),
    head: async (key) => ({ etag: (await infoOf(key)).content_hash ?? "" }),
    async put(key, body) {
      if (key.endsWith("/")) {
        await ask(s3, "files/create_folder_v2", { path: at(key) }).catch((e) => { if (!(e instanceof Denied && /conflict\/folder/.test(e.code))) throw e; });
        return "";
      }
      return same(await jsonOf<Entry>(await ask(s3, "files/upload", commit(key), { body, content: true, timeout: PATIENCE })), sumOfBuffer(dropboxSum, body));
    },
    remove: async (key) => void (await ask(s3, "files/delete_v2", { path: at(key) })),
    async copy(from, to) {
      const go = async () => (await jsonOf<{ metadata: Entry }>(await ask(s3, "files/copy_v2", { from_path: at(from), to_path: at(to) }, { timeout: PATIENCE }))).metadata.content_hash ?? "";
      try {
        return await go();
      } catch (e) {
        if (!(e instanceof Denied && /^to\/conflict/.test(e.code))) throw e;
        await ask(s3, "files/delete_v2", { path: at(to) }); // from an earlier try, or deleted twice on one day
        return go();
      }
    },
    async begin() {
      const { session_id } = await jsonOf<{ session_id: string }>(await ask(s3, "files/upload_session/start", { close: false }, { body: Buffer.alloc(0), content: true }));
      sessions.set(session_id, { at: 0, sum: dropboxSum() });
      return session_id;
    },
    async part(_, id, n, body) {
      const s = sessions.get(id)!;
      await ask(s3, "files/upload_session/append_v2", { cursor: { session_id: id, offset: s.at }, close: false }, { body, content: true, timeout: PATIENCE }).catch((e) => {
        // It had arrived already, only the answer was lost.
        if (!(e instanceof Denied && /incorrect_offset/.test(e.code) && Number(e.code.split(" ").at(-1)) === s.at + body.length)) throw e;
      });
      s.sum.add(body);
      s.at += body.length;
      return String(n);
    },
    async finish(key, id) {
      const s = sessions.get(id)!;
      const sum = (s.all ??= s.sum.end()); // it can be asked twice
      const done = await ask(s3, "files/upload_session/finish", { cursor: { session_id: id, offset: s.at }, commit: commit(key) }, { body: Buffer.alloc(0), content: true, timeout: PATIENCE }).then((r) => jsonOf<Entry>(r)).catch(async (e) => {
        // It was put together already, only the answer was lost.
        const there = e instanceof Denied && /lookup_failed/.test(e.code) ? await infoOf(key).catch(missing) : undefined;
        if (there?.content_hash === sum) return there;
        throw e;
      });
      if (done.content_hash !== sum) throw new Denied(0, "", "올린 파일이 원본과 다름");
      sessions.delete(id);
      return sum;
    },
    forget: async (_, id) => void sessions.delete(id), // Dropbox throws it away by itself
    tree: async (key) => void (await ask(s3, "files/delete_v2", { path: at(key) }, { timeout: PATIENCE })),
    mark: (file) => sumOfFile(dropboxSum, file),
  };
}
