import { check, Cancelled, each, signal, sleep } from "./cancel";
import { keepAccount } from "./cloud-accounts";
import { NoSpace } from "./exec";
import { Denied, Later, LONG, PATIENCE, type Found, type Near, type Talk } from "./s3";
import { forgetPass, passOf } from "./signin";
import { quickXor, sumOfBuffer, sumOfFile, type Sum } from "./sums";
import type { S3 } from "./types";
import { send } from "./upload-speed";

// Microsoft OneDrive, which has real folders. A file is found by its path.
const GRAPH = `${process.env.BACKUP_ONEDRIVE_ENDPOINT ?? "https://graph.microsoft.com"}/v1.0/me/drive`;
const NAME = "원드라이브";
const NOTHING = sumOfBuffer(quickXor, Buffer.alloc(0));
const REPLACE = "@microsoft.graph.conflictBehavior=replace";

type Item = { id: string; name: string; size: number; folder?: { childCount: number }; file?: { hashes?: { quickXorHash?: string } } };
type Ask = { method?: string; json?: object; body?: Buffer; headers?: Record<string, string>; timeout?: number; open?: boolean }; // open: the address is a pass by itself

async function ask(s3: S3, url: string, { method = "GET", json, body, headers = {}, timeout = 60000, open }: Ask = {}, again = true): Promise<Response> {
  check();
  const stop = signal();
  const r = await send(url, {
    method, cache: "no-store", redirect: open ? "manual" : "follow", body: json ? JSON.stringify(json) : body,
    headers: { ...headers, ...(json ? { "content-type": "application/json" } : body && { "content-type": "application/octet-stream" }), ...(!open && { authorization: `Bearer ${await passOf(s3)}` }) },
  }, timeout, stop).catch(() => {
    if (stop?.aborted) throw new Cancelled();
    throw new Later(`${NAME}에 연결할 수 없음. 인터넷 문제`);
  });
  if (r.ok || (open && (r.status === 303 || r.status === 416))) return r;
  const code = String((await r.json().catch(() => null))?.error?.code ?? "");
  if (r.status === 401 && again && !open) {
    forgetPass(s3); // it ended early
    return ask(s3, url, { method, json, body, headers, timeout, open }, false);
  }
  if (r.status === 507 || /quotaLimitReached|insufficientStorage/i.test(code)) throw new NoSpace(`${NAME}의 용량이 모자람`);
  if ([408, 423, 429].includes(r.status) || r.status >= 500) {
    await sleep(Math.min(Number(r.headers.get("retry-after")) || 0, 300) * 1000);
    throw new Later(`${NAME}가 응답하지 못함. (${code || r.status})`);
  }
  if (r.status === 400 && /invalidRequest|nameContains|invalidName/i.test(code)) throw new Denied(400, code, `${NAME}가 받지 않는 파일 이름이 있음. 해결 방법은 압축 파일 하나로 올리기 또는 그 폴더 제외`);
  throw new Denied(r.status, code, r.status === 401 || r.status === 403 ? `${NAME}에 저장할 권한이 없음. (${code || r.status})` : `${NAME}가 거절함. (${code || r.status})`);
}

const clean = (key: string) => key.replace(/\/+$/, "");
const at = (key: string, what = "") => (clean(key) ? `${GRAPH}/root:/${clean(key).split("/").map(encodeURIComponent).join("/")}${what && `:/${what}`}` : `${GRAPH}/root${what && `/${what}`}`);
const etagOf = (i: Item) => i.file?.hashes?.quickXorHash ?? (i.size ? "" : NOTHING);
const itemOf = async (r: Response) => (await r.json().catch(() => { throw new Later(`${NAME}의 응답이 중간에 끊김`); })) as Item;

export async function oneFolder(s3: S3, key: string) {
  const item = await ask(s3, at(key)).then(itemOf).catch((e) => {
    if (e instanceof Denied && e.status === 404) return undefined;
    throw e;
  });
  if (!item) return;
  return { id: item.id, folder: !!item.folder, rename: (name: string, parent?: string) => ask(s3, GRAPH + "/items/" + encodeURIComponent(item.id), { method: "PATCH", json: { name, ...(parent && { parentReference: { id: parent } }), "@microsoft.graph.conflictBehavior": "fail" } }) };
}

// Where its website shows it: an address of its own, only for those who may see it already.
export async function oneLink(s3: S3, key: string): Promise<string | undefined> {
  const { webUrl } = await (await ask(s3, `${at(key)}?$select=id,webUrl`)).json() as { webUrl?: string };
  return webUrl && !/[?&](authkey|e)=/i.test(webUrl) ? webUrl : undefined; // never one with a pass in it
}

export async function oneParent(s3: S3, key: string): Promise<string> {
  const existing = await oneFolder(s3, key);
  if (existing?.folder) return existing.id;
  if (!key || existing) throw new Error("이미 사용 중인 폴더");
  const parts = key.split("/"), name = parts.pop();
  const parent = await oneParent(s3, parts.join("/"));
  return (await itemOf(await ask(s3, `${GRAPH}/items/${parent}/children`, { method: "POST", json: { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" } }))).id;
}

export function talkOneDrive(s3: S3): Talk {
  const folders = new Map<string, Promise<string>>(); // path to id, of those that are there for sure
  const sessions = new Map<string, { size: number; at: number; sum: Sum }>();

  // The id of a folder, which is made when it is not there.
  function folder(path: string): Promise<string> {
    const known = folders.get(path);
    if (known) return known;
    const made = (async () => {
      const look = async () => (await itemOf(await ask(s3, at(path, "").concat("?$select=id")))).id;
      try {
        return await look();
      } catch (e) {
        if (!path || !(e instanceof Denied) || e.status !== 404) throw e;
      }
      const cut = path.lastIndexOf("/");
      const parent = await folder(path.slice(0, Math.max(cut, 0)));
      try {
        return (await itemOf(await ask(s3, `${GRAPH}/items/${parent}/children`, { method: "POST", json: { name: path.slice(cut + 1), folder: {}, "@microsoft.graph.conflictBehavior": "fail" } }))).id;
      } catch (e) {
        if (e instanceof Denied && e.status === 409) return look(); // somebody else was quicker
        throw e;
      }
    })();
    folders.set(path, made);
    made.catch(() => folders.delete(path));
    return made;
  }
  const same = (item: Item, size: number, sum: string) => {
    if (item.size !== size || (etagOf(item) && etagOf(item) !== sum)) throw new Later("올린 파일이 원본과 다름");
    return sum;
  };
  const infoOf = async (key: string) => itemOf(await ask(s3, `${at(key)}?$select=id,name,size,file,folder`));

  return {
    async room() {
      const { quota, owner } = await (await ask(s3, `${GRAPH}?$select=quota,owner`)).json() as { quota?: { total?: number; remaining?: number }; owner?: { user?: { email?: string } } };
      keepAccount(s3.secretKey, owner?.user?.email);
      return quota?.total ? { total: quota.total, free: Math.max(0, quota.remaining ?? 0) } : { total: null, free: null };
    },
    async page(prefix, _, most) {
      if (most === 1) {
        await ask(s3, `${GRAPH}?$select=id`); // only whether it may be used
        return { found: [], next: "" };
      }
      const found: Found[] = [];
      const missing = (e: unknown) => { if (e instanceof Denied && e.status === 404) return undefined; throw e; };
      if (prefix && !prefix.endsWith("/")) {
        const item = await infoOf(prefix).catch(missing);
        return { found: item?.file ? [{ key: prefix, size: item.size, etag: etagOf(item) }] : [], next: "" };
      }
      for (let level = [prefix]; level.length;) {
        const deeper: string[] = [];
        await each(level, async (here) => {
          for (let url = `${at(here, "children")}?$top=999&$select=id,name,size,file,folder`; url;) {
            const r = await ask(s3, url).catch(missing);
            if (!r) return;
            const list = await r.json().catch(() => { throw new Later(`${NAME}의 응답이 중간에 끊김`); }) as { value: Item[]; "@odata.nextLink"?: string };
            for (const item of list.value) {
              if (!item.folder) found.push({ key: here + item.name, size: item.size, etag: etagOf(item) });
              else if (item.folder.childCount) deeper.push(`${here}${item.name}/`);
              else found.push({ key: `${here}${item.name}/`, size: 0, etag: "" }); // only empty ones count as something of their own
            }
            url = list["@odata.nextLink"] ?? "";
          }
        });
        level = deeper;
      }
      return { found, next: "" };
    },
    async near(prefix, most = Infinity) {
      const all: Near[] = [];
      for (let url = `${at(prefix, "children")}?$top=999&$select=id,name,size,file,folder,lastModifiedDateTime`; url && all.length < most;) {
        const list = await (await ask(s3, url)).json().catch(() => { throw new Later(`${NAME}의 응답이 중간에 끊김`); }) as { value: (Item & { lastModifiedDateTime?: string })[]; "@odata.nextLink"?: string };
        all.push(...list.value.map((i) => ({ name: i.name, folder: !!i.folder, size: i.folder ? null : i.size, at: i.lastModifiedDateTime })));
        url = list["@odata.nextLink"] ?? "";
      }
      return all;
    },
    open: (key, from) => ask(s3, at(key, "content"), { timeout: LONG, ...(from && { headers: { range: `bytes=${from}-` } }) }),
    get: async (key) => (await ask(s3, at(key, "content"))).text().catch(() => { throw new Later(`${NAME}의 응답이 중간에 끊김`); }),
    head: async (key) => ({ etag: etagOf(await infoOf(key)) }),
    async put(key, body) {
      if (key.endsWith("/")) {
        await folder(clean(key));
        return "";
      }
      return same(await itemOf(await ask(s3, `${at(key, "content")}?${REPLACE}`, { method: "PUT", body, timeout: PATIENCE })), body.length, sumOfBuffer(quickXor, body));
    },
    remove: async (key) => { folders.clear(); await ask(s3, at(key), { method: "DELETE" }); },
    async copy(from, to) {
      const item = await infoOf(from);
      const cut = to.lastIndexOf("/");
      const parent = await folder(to.slice(0, Math.max(cut, 0)));
      const r = await ask(s3, `${GRAPH}/items/${item.id}/copy?${REPLACE}`, { method: "POST", json: { parentReference: { id: parent }, name: to.slice(cut + 1) } });
      const watch = r.headers.get("location");
      if (!watch) throw new Later(`${NAME}가 응답하지 못함. (copy)`);
      // Done behind the scenes, mostly within a second.
      for (let wait = 300, until = Date.now() + PATIENCE; ; wait = Math.min(wait * 1.5, 5000)) {
        await sleep(wait);
        const now = await ask(s3, watch, { open: true });
        const { status } = now.status === 303 ? { status: "completed" } : (await now.json().catch(() => ({}))) as { status?: string };
        if (status === "completed") return etagOf(item) || etagOf(await infoOf(to));
        if (status === "failed" || Date.now() > until) throw new Later(`${NAME}가 응답하지 못함. (copy)`);
      }
    },
    // The parts have to come one after the other. The address of the upload is its id.
    async begin(key, _, size) {
      const { uploadUrl } = await (await ask(s3, at(key, "createUploadSession"), { method: "POST", json: { item: { "@microsoft.graph.conflictBehavior": "replace" } } })).json() as { uploadUrl?: string };
      if (uploadUrl) sessions.set(uploadUrl, { size, at: 0, sum: quickXor() });
      return uploadUrl ?? "";
    },
    async part(_, id, n, body) {
      const s = sessions.get(id)!;
      const end = s.at + body.length;
      const r = await ask(s3, id, { method: "PUT", open: true, body, headers: { "content-range": `bytes ${s.at}-${end - 1}/${s.size}` }, timeout: PATIENCE }).catch((e) => {
        if (end === s.size && e instanceof Denied && e.status === 404) return undefined; // the last one had arrived, which closed the upload; finish looks at it
        throw e;
      });
      if (r?.status === 416) {
        // It had arrived already, only the answer was lost.
        const next = end < s.size ? ((await (await ask(s3, id, { open: true })).json()) as { nextExpectedRanges?: string[] }).nextExpectedRanges?.[0] : undefined;
        if (end < s.size && Number(next?.split("-")[0]) !== end) throw new Denied(416, "", "올리던 파일이 중간에 어긋남");
      }
      s.sum.add(body);
      s.at = end;
      return String(n);
    },
    async finish(key, id) {
      const s = sessions.get(id)!;
      const sum = s.sum.end();
      const item = await infoOf(key);
      if (item.size !== s.size || (etagOf(item) && etagOf(item) !== sum)) throw new Denied(0, "", "올린 파일이 원본과 다름");
      sessions.delete(id);
      return sum;
    },
    forget: async (_, id) => { sessions.delete(id); await ask(s3, id, { method: "DELETE", open: true }); },
    tree: async (key) => { folders.clear(); await ask(s3, at(key), { method: "DELETE" }); },
    mark: (file) => sumOfFile(quickXor, file),
  };
}
