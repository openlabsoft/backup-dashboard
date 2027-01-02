import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { sleep } from "./cancel";
import { key } from "./depot-place";
import { drillHome } from "./drill";
import { exec } from "./exec";
import { HOMES, SYSTEM } from "./explore-empty";
import { realNear } from "./explore-guard";
import { soon } from "./explore-lines";
import { freeName } from "./free-name";
import { placesOf } from "./places";
import { isRoot, windows } from "./platform";
import type { Put, Under } from "./restore-log";
import { BEFORE, UNPACKED, UNPACKS } from "./restore-types";
import { dataDir, read, shared, tempOf } from "./store";
import { isRepo } from "./svn";
import type { Job } from "./types";
import { walk } from "./zip";

// The part of a restore that deals with the original folders: whether one may be exchanged at all, and the exchange itself.
// What is there is never deleted nor written into. It gets another name on the same drive, and that name goes back when anything fails.
export const isIn = (at: string, top: string) => key(at).startsWith(key(top)); // or the same
const HELD = ["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"];
export class InUse extends Error {}
const BY_CHANCE = new RegExp(`${UNPACKED}[\\da-f]{8}$`);

export const there = (at: string) => fs.lstat(at).then(() => true, (e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return false; throw e; });

// The folder that a backup is unpacked into, beside the one that it is for: the first name that is free, "Source_restoring", "Source_restoring_2".
const workAt = (at: string, n: number) => `${at}${UNPACKS}${n > 1 ? `_${n}` : ""}`;
export async function workFor(at: string) { for (let n = 1; ; n++) if (!(await there(workAt(at, n)))) return workAt(at, n); }
const idOf = (at: string) => fs.lstat(at, { bigint: true }).then((s) => `${s.dev}:${s.ino}`);
// Makes it. Never one that is there already, also when that came only now.
export async function makeWork(at: string, { ids = {} }: Pick<Under, "ids"> = {}): Promise<{ work: string; ids: Record<string, string> }> {
  await fs.mkdir(path.dirname(at), { recursive: true });
  for (let n = 1; ; n++) {
    const work = workAt(at, n);
    if (await there(work)) continue;
    try { await fs.mkdir(work); } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") continue; throw e; }
    return { work, ids: { ...ids, [work]: await idOf(work) } };
  }
}

// Why a folder that a card takes its backups from cannot be exchanged. file: it can be a single file, as the database of Gitea.
export async function whyNotPut(job: Job, at: string, file = false): Promise<string> {
  if (!at || !path.isAbsolute(at)) return "원래 위치를 모름";
  if (path.dirname(path.resolve(at)) === path.resolve(at)) return "드라이브 맨 위 전체는 복원 불가";
  const now = await fs.lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return null; throw new Error(`원래 위치를 열 수 없음: ${at} (${e.code})`); });
  if (now && !now.isDirectory() && !(file && now.isFile())) return now.isSymbolicLink() ? "원래 위치가 링크라 복원 불가" : "원래 위치가 폴더가 아님";
  const real = await realNear(at), own = [process.cwd(), dataDir].map((one) => path.resolve(one));
  if ([at, real].some((one) => SYSTEM.test(one) || HOMES.test(one) || own.some((mine) => isIn(one, mine) || isIn(mine, one)))) return "시스템이나 프로그램 폴더라 불가";
  const { jobs, trash, depots } = await read(), cards = [...jobs, ...(trash ?? []).map((t) => t.job)];
  const stores = [drillHome, ...(depots ?? []).filter((d) => !d.drive).map((d) => d.dest), ...cards.flatMap((one) => [...placesOf(one).filter((p) => !p.drive).map((p) => p.dest), ...(one.stores ?? []).map((s) => s.dest), tempOf(one), one.drill?.dir])].filter((one): one is string => !!one && path.isAbsolute(one));
  for (const store of new Set(stores)) for (const one of [store, await soon(realNear(store)) ?? store]) if (isIn(one, real) || isIn(one, at) || isIn(real, one)) return `저장소나 중간 저장 폴더와 겹쳐 복원 불가: ${store}`;
  const busy = jobs.find((one) => one.id !== job.id && shared.active.has(one.id) && one.source && path.isAbsolute(one.source) && (isIn(one.source, at) || isIn(at, one.source)));
  return busy ? `"${busy.name}" 백업 중. 끝난 뒤 가능` : "";
}

const IN_ITSELF = "원본 폴더와 그 안에는 복원할 수 없음";
const idAt = (at: string) => fs.stat(at, { bigint: true }).then((s) => (s.ino ? `${s.dev} ${s.ino}` : ""), () => "");
// Another folder to restore into. A new one is made in it, called as the original, so nothing that is there is ever written over.
// own: every folder that the card is backed up from, for in one of them it would be in the next backup too.
export async function newIn(job: Job, dir: string, own: string[]): Promise<{ at: string; why: string }> {
  const up = path.resolve(dir), its = await fs.stat(up).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return null; throw new Error(`폴더를 열 수 없음: ${up} (${e.code})`); });
  const name = path.basename(path.resolve(job.source)) || job.name.replace(/[\\/:*?"<>|]/g, "_"), at = path.join(up, freeName(name, its?.isDirectory() ? await fs.readdir(up) : []));
  if (its && !its.isDirectory()) return { at, why: "폴더가 아님" };
  const real = await realNear(at);
  for (const source of own) if (source && path.isAbsolute(source)) for (const one of [source, await soon(realNear(source)) ?? source]) if (isIn(at, one) || isIn(real, one)) return { at, why: IN_ITSELF };
  // The same folder by another way, such as its name in the network.
  const ids = new Set((await Promise.all(own.map(idAt))).filter(Boolean));
  for (let top = up; ; top = path.dirname(top)) { const id = await idAt(top); if (id && ids.has(id)) return { at, why: IN_ITSELF }; if (path.dirname(top) === top) break; }
  return { at, why: await whyNotPut(job, at) };
}

// Which unpacked folder belongs where. into: the whole backup.
export async function putsOf(job: Job, into: string): Promise<Put[]> {
  let from = into;
  if (job.type === "svn") { // one repository on its own lies in the backup under its name, see svn.ts
    const names = await fs.readdir(into), name = path.basename(path.resolve(job.source));
    if (names.length === 1 && isRepo(path.join(into, names[0])) && (isRepo(job.source) || (!existsSync(job.source) && names[0].toLowerCase() === name.toLowerCase()))) from = path.join(into, names[0]);
  }
  return [{ at: path.resolve(job.source), from }];
}

const two = (n: number) => String(n).padStart(2, "0");
export const stampOf = (at: Date) => `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
// What the folder that is there now will be called: "Gitea_before-restore_20270101-235900".
export async function nameOld(puts: Put[], at = new Date()) {
  for (const put of puts) {
    if (!(await there(put.at))) { delete put.old; continue; }
    const up = path.dirname(put.at);
    put.old = path.join(up, freeName(`${path.basename(put.at)}${BEFORE}${stampOf(at)}`, await fs.readdir(up)));
  }
}

// Who may do what in the new folder, as in the one that is there now: itself and every folder in it whose rights are its own.
// A backup does not have them. Files have those of their folder.
const RIGHTS = `
$ErrorActionPreference = 'Stop'
$from = $env:BACKUP_FROM.TrimEnd('\\'); $to = $env:BACKUP_TO.TrimEnd('\\')
if ([IO.File]::Exists($from)) { $new = New-Object Security.AccessControl.FileSecurity; $new.SetSecurityDescriptorSddlForm((New-Object IO.FileInfo $from).GetAccessControl('Access').GetSecurityDescriptorSddlForm('Access'), 'Access'); (New-Object IO.FileInfo $to).SetAccessControl($new); exit 0 }
function put($a, $b) { $acl = (New-Object IO.DirectoryInfo $a).GetAccessControl('Access'); $new = New-Object Security.AccessControl.DirectorySecurity; $new.SetSecurityDescriptorSddlForm($acl.GetSecurityDescriptorSddlForm('Access'), 'Access'); (New-Object IO.DirectoryInfo $b).SetAccessControl($new) }
put $from $to
$left = 0; $wait = New-Object Collections.Generic.Stack[string]; $wait.Push($from)
while ($wait.Count) {
  $here = $wait.Pop()
  foreach ($one in [IO.Directory]::GetDirectories($here)) {
    $other = $to + $one.Substring($from.Length)
    if (([IO.File]::GetAttributes($one) -band [IO.FileAttributes]::ReparsePoint) -or -not [IO.Directory]::Exists($other)) { continue }
    try {
      $acl = (New-Object IO.DirectoryInfo $one).GetAccessControl('Access')
      if ($acl.AreAccessRulesProtected -or $acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]).Count) { put $one $other }
      $wait.Push($one)
    } catch { $left++ }
  }
}
exit $(if ($left) { 7 } else { 0 })
`;
export async function sameRights({ at, from }: Put): Promise<void> {
  if (!(await there(at))) return;
  if (windows) {
    const { code, output } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(RIGHTS, "utf16le").toString("base64")], { env: { ...process.env, BACKUP_FROM: at, BACKUP_TO: from } });
    if (code !== 0) throw new Error(code === 7 ? "원래 폴더 안에 권한을 읽거나 옮길 수 없는 폴더가 있음" : `원래 폴더의 권한을 옮기지 못함. ${output.slice(-200)}`.trim());
    return;
  }
  const { uid, gid, mode } = await fs.stat(at), file = (await fs.stat(from)).isFile();
  await fs.chmod(from, mode);
  if (!file) for await (const { name, folder } of walk(from, [])) {
    const was = await fs.lstat(path.join(at, name)).catch(() => null), now = path.join(from, name);
    if (was && was.isDirectory() === folder) await fs.chmod(now, was.mode);
    if (isRoot()) await fs.chown(now, was?.uid ?? uid, was?.gid ?? gid);
  }
  if (isRoot()) await fs.chown(from, uid, gid);
}

// A file that was just written is often held for a moment by a virus scanner. Longer than that it is in use.
async function rename(from: string, to: string, tries = 20) {
  for (; ; tries--) {
    try { return await fs.rename(from, to); } catch (e) {
      if (!HELD.includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      if (!tries) throw new InUse(`다른 프로그램이 사용 중이라 바꿀 수 없음: ${from}`);
      await sleep(250);
    }
  }
}
// What was there gets its other name, and the new one its place. Of several all or none.
export async function exchange(puts: Put[]) {
  // A database that is a file of its own: what was not written into it yet lies beside it, and would be read into the new one.
  for (const { at, from } of puts) if ((await fs.stat(from)).isFile()) for (const end of ["-wal", "-journal"]) if (await fs.stat(at + end).then((s) => s.size > 0, () => false)) throw new InUse(`데이터베이스가 아직 닫히지 않음: ${at}${end}`);
  try {
    for (const { at, from, old } of puts) {
      if (old) { if (await there(old)) throw new Error(`같은 이름의 폴더가 이미 있음: ${old}`); await rename(at, old); }
      else if (await there(at)) throw new Error(`원래 위치에 새 폴더가 생겨 복원 불가: ${at}`);
      await fs.mkdir(path.dirname(at), { recursive: true });
      await rename(from, at);
    }
  } catch (e) {
    await putBack(puts);
    throw e;
  }
}
// As it was before. Does only what is still to be done, so it can be asked for at any point.
export async function putBack(puts: Put[]) {
  for (const { at, from, old } of puts.toReversed()) {
    if (!(await there(from)) && (await there(at)) && (!old || (await there(old)))) await rename(at, from, 120);
    if (old && (await there(old)) && !(await there(at))) await rename(old, at, 120);
  }
}
export const isPut = async (puts: Put[]) => { for (const { at, from } of puts) if ((await there(from)) || !(await there(at))) return false; return true; };

// Only what it wrote down when it made it, and only as long as that is still the same folder.
export async function clearWork({ work: first, more = [], ids = {}, puts = [] }: Pick<Under, "work" | "more" | "ids" | "puts">) {
  for (const work of [first, ...more]) if (work && (ids[work] ? ids[work] === await idOf(work).catch(() => "") : BY_CHANCE.test(path.basename(work))) && !puts.some(({ at }) => isIn(at, work)) && await fs.lstat(work).then((s) => s.isDirectory(), () => false)) await fs.rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch((e) => console.error("restore not tidied up", work, e));
}
export async function sizeIn(at: string) {
  let sum = 0;
  const own = await fs.stat(at);
  if (own.isFile()) return own.size;
  for await (const e of walk(at, [])) if (!e.folder) sum += await fs.stat(path.join(at, e.name)).then((s) => s.size, () => 0);
  return sum;
}