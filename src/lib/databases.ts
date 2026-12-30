import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Worker } from "node:worker_threads";
import { createGzip } from "node:zlib";
import { ask, type Call, fetchTo, hold, program, said, shell } from "./call";
import { always, check, count, signal } from "./cancel";
import type { Phase } from "./fill";
import { hash } from "./gitea";
import { type Database, USUAL_USER, viaOf } from "./held";
import { windows } from "./platform";
import { readGz, readTar, Tar } from "./tar";
import { cat, drop as dropThere, dropFolder, list, meet, sumOf, systemThere, tarOf, winThere } from "./there";
import type { Job } from "./types";
import { readZip, zipFolder } from "./zip";

// Each database is saved with the tool that comes with it, while it stays on. What it saves is read again before it counts.
type Work = { dir: string; phase: Phase; id: string }; // id: marks what this backup leaves on the server for a while
type Way = { test: (job: Job) => Promise<string>; save: (job: Job, work: Work) => Promise<string | void> }; // save: gives back what is worth knowing

const pack = () => createGzip({ level: 1 });
const lines = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const safe = (name: string) => name.replace(/[^\p{L}\p{N}_.-]/gu, "_").slice(0, 60);
const no2 = (n: number) => String(n).padStart(2, "0");

// Who to sign in as: what was typed, or else what the container was made with.
const MADE: Partial<Record<Database, { user?: string[]; password: string[] }>> = {
  postgres: { user: ["POSTGRES_USER"], password: ["POSTGRES_PASSWORD"] },
  mysql: { password: ["MYSQL_ROOT_PASSWORD"] },
  mariadb: { password: ["MARIADB_ROOT_PASSWORD", "MYSQL_ROOT_PASSWORD"] },
  mssql: { password: ["MSSQL_SA_PASSWORD", "SA_PASSWORD"] },
  mongodb: { user: ["MONGO_INITDB_ROOT_USERNAME"], password: ["MONGO_INITDB_ROOT_PASSWORD"] },
  redis: { password: ["REDIS_PASSWORD"] },
  elasticsearch: { password: ["ELASTIC_PASSWORD"] },
};
async function login(job: Job): Promise<{ user: string; password: string }> {
  let made: Record<string, string> = {}, words: string[] = [];
  const from = MADE[job.type as Database]!;
  if (job.container && (!job.user || !job.password)) {
    const [inside] = JSON.parse(await ask(job, ["inspect", job.container], "컨테이너의 설정을 읽을 수 없음.", { raw: true })) as [{ Config: { Env: string[] | null; Cmd: string[] | null } }];
    made = Object.fromEntries((inside.Config.Env ?? []).map((e) => [e.slice(0, e.indexOf("=")), e.slice(e.indexOf("=") + 1)]));
    words = inside.Config.Cmd ?? [];
  }
  const find = async (names: string[] = []) => {
    for (const name of names) {
      if (made[name]) return made[name];
      if (made[`${name}_FILE`]) return (await ask(job, ["cat", made[`${name}_FILE`]], "컨테이너의 비밀번호 파일을 읽을 수 없음.")).split(/\r?\n/)[0];
    }
  };
  const asked = words.indexOf("--requirepass");
  return {
    user: job.user || await find(from.user) || USUAL_USER[job.type] || "",
    password: job.password || await find(from.password) || (asked >= 0 ? words[asked + 1] : "") || "",
  };
}

// The programs talk to the database of the same computer. In a container and over SSH they find it by themselves, unless a port was given.
const tcp = (job: Job, host: string, port: string) => (viaOf(job) === "local" || job.dbPort ? [host, "127.0.0.1", ...(job.dbPort ? [port, String(job.dbPort)] : [])] : []);

// ---- What a database says of itself while a dump comes: it all goes into one file here.

async function mustEnd(file: string, mark: RegExp) {
  const { last } = await readGz(file);
  if (!mark.test(last.toString("utf8"))) throw new Error("덤프가 끝까지 만들어지지 않음");
}

const postgres: Way = (() => {
  const call = async (job: Job): Promise<{ base: string[]; call: Call }> => {
    await meet(job);
    const { user, password } = await login(job);
    // Installed without a password, the account of the system called postgres is let in.
    const own = !password && !job.container && viaOf(job) !== "docker" && (viaOf(job) === "local" ? !windows : systemThere(job) === "linux");
    return { base: ["-U", user, "-w", ...(own ? (job.dbPort ? ["-p", String(job.dbPort)] : []) : tcp(job, "-h", "-p"))], call: { ...(password && { secret: ["PGPASSWORD", password] as [string, string] }), ...(own && { user: "postgres" }) } };
  };
  return {
    async test(job) {
      const { base, call: how } = await call(job);
      await program(job, ["pg_dumpall"]);
      const able = await ask(job, [await program(job, ["psql"]), ...base, "-d", "postgres", "-Atc", "select rolsuper from pg_roles where rolname = current_user"], "로그인할 수 없음.", how);
      if (lines(able).at(-1) !== "t") throw new Error("전체를 백업할 권한이 없는 계정. 관리자(superuser) 계정 필요");
      return "정상";
    },
    async save(job, { dir, phase }) {
      const { base, call: how } = await call(job), file = path.join(dir, "all.sql.gz");
      await phase("dump");
      await fetchTo(job, [await program(job, ["pg_dumpall"]), ...base], file, "pg_dumpall이 실패함.", [pack()], how);
      await phase("verify");
      await mustEnd(file, /-- PostgreSQL database cluster dump complete/);
    },
  };
})();

const mysql = (dumps: string[], clients: string[]): Way => {
  const call = async (job: Job): Promise<{ base: string[]; call: Call }> => {
    const { user, password } = await login(job);
    return { base: [`--user=${user}`, ...tcp(job, "-h", "-P")], call: password ? { secret: ["MYSQL_PWD", password] } : {} };
  };
  const query = async (job: Job, sql: string) => {
    const { base, call: how } = await call(job);
    return lines(await ask(job, [await program(job, clients), ...base, "-N", "-B", "-e", sql], "로그인할 수 없음.", how));
  };
  // Tables of an old kind know no transactions: nothing may be written while they are saved.
  const old = (job: Job) => query(job, "select concat(table_schema, '.', table_name) from information_schema.tables where table_type = 'BASE TABLE' and engine is not null and engine not in ('InnoDB', 'ROCKSDB') and table_schema not in ('mysql', 'sys', 'information_schema', 'performance_schema')");
  return {
    async test(job) {
      await program(job, dumps);
      const grants = await query(job, "show grants");
      if (!grants.some((g) => /^GRANT .*(ALL PRIVILEGES|SELECT).* ON \*\.\* /i.test(g))) throw new Error("전체를 백업할 권한이 없는 계정. root처럼 모든 데이터베이스를 읽을 수 있는 계정 필요");
      return "정상";
    },
    async save(job, { dir, phase }) {
      const { base, call: how } = await call(job), file = path.join(dir, "all.sql.gz");
      await phase("dump");
      const locks = (await old(job)).length;
      await fetchTo(job, [await program(job, dumps), ...base, "--all-databases", locks ? "--lock-all-tables" : "--single-transaction", "--quick", "--routines", "--events", "--triggers", "--hex-blob"], file, `${path.basename(dumps[0])}이 실패함.`, [pack()], how);
      await phase("verify");
      await mustEnd(file, /-- Dump completed/);
      if (locks) return `트랜잭션을 지원하지 않는 테이블 ${locks}개가 있어 덤프하는 동안 쓰기를 막음`;
    },
  };
};

// To a screen redis-cli also writes the 40 letters that end what a server sends. They are not part of the file.
function noMark() {
  let last = Buffer.alloc(0);
  return new Transform({
    transform(part: Buffer, _, done) {
      const all = Buffer.concat([last, part]), keep = Math.max(0, all.length - 64);
      last = Buffer.from(all.subarray(keep));
      done(null, all.subarray(0, keep));
    },
    flush(done) {
      const marked = /^[0-9a-f]{40}$/.test(last.subarray(-40).toString("latin1")) && last.at(-49) === 0xff;
      done(null, marked ? last.subarray(0, -40) : last);
    },
  });
}
const redis: Way = (() => {
  const call = async (job: Job): Promise<{ base: string[]; call: Call }> => {
    const { user, password } = await login(job);
    return { base: [...tcp(job, "-h", "-p"), ...(user ? ["--user", user] : [])], call: password ? { secret: ["REDISCLI_AUTH", password] } : {} };
  };
  return {
    async test(job) {
      const { base, call: how } = await call(job);
      const answer = await ask(job, [await program(job, ["redis-cli", "valkey-cli", "memurai-cli"]), ...base, "ping"], "로그인할 수 없음.", how);
      if (lines(answer).at(-1) !== "PONG") throw new Error(`로그인할 수 없음. ${answer.slice(-200)}`);
      return "정상";
    },
    async save(job, { dir, phase }) {
      const { base, call: how } = await call(job), file = path.join(dir, "dump.rdb.gz");
      await phase("dump");
      await fetchTo(job, [await program(job, ["redis-cli", "valkey-cli", "memurai-cli"]), ...base, "--rdb", "-"], file, "redis-cli가 실패함.", [noMark(), pack()], how);
      await phase("verify");
      const { first, last } = await readGz(file);
      // Its last byte before the checksum is always the same.
      if (!/^(REDIS|VALKEY)\d/.test(first.toString("latin1")) || last.at(-9) !== 0xff) throw new Error("RDB 파일이 끝까지 만들어지지 않음");
    },
  };
})();

const mongodb: Way = (() => {
  const call = async (job: Job): Promise<{ base: string[]; call: Call }> => {
    const { user, password } = await login(job);
    return { base: [...(job.dbPort ? ["--port", String(job.dbPort)] : []), ...(user ? ["--username", user, "--authenticationDatabase", "admin"] : [])], call: user ? { input: `${password}\n` } : {} };
  };
  const dump = async (job: Job) => program(job, ["mongodump"]);
  const alone = /oplog|replica/i;
  // The shell can be somewhere else than the tools.
  const mongosh = (job: Job) => program(job, ["mongosh"]).catch(() => program({ ...job, tools: undefined }, ["mongosh"]));
  const sign = async (job: Job): Promise<Call> => { const { user, password } = await login(job); return { env: { ...(user && { BD_USER: user }) }, ...(user && { secret: ["BD_PASSWORD", password] as [string, string] }) }; };
  const enter = (job: Job) => `const a = new Mongo("mongodb://127.0.0.1:${job.dbPort ?? 27017}/?directConnection=true").getDB("admin"); if (process.env.BD_USER) a.auth(process.env.BD_USER, process.env.BD_PASSWORD);`;
  // Nothing is written until its input ends; reading goes on.
  const still = (job: Job) => `${enter(job)} let over = false; for (const e of ["data", "end", "close"]) process.stdin.on(e, () => { over = true; }); process.stdin.resume(); const r = a.fsyncLock(); if (!r.ok) throw new Error(r.errmsg); print("BD-LOCKED"); while (!over) sleep(300); print("BD-OPEN " + a.fsyncUnlock().ok);`;
  const failed = (output: string) => new Error(/auth/i.test(output) ? "로그인할 수 없음. 계정 또는 비밀번호 문제" : `mongodump가 실패함. ${output.slice(-300)}`);
  return {
    async test(job) {
      const { base, call: how } = await call(job);
      // Saves the small collection with the version to nowhere: that needs the right to read what a backup reads first.
      const { code, output } = await said(job, [await dump(job), ...base, "--db", "admin", "--collection", "system.version", "--archive"], how);
      if (code !== 0) throw failed(output);
      const shell = await mongosh(job).catch(() => "");
      if (!shell) return "정상. mongosh 프로그램이 없어서 복제 세트일 때만 백업 가능";
      const set = await said(job, [shell, "--nodb", "--quiet", "--eval", `${enter(job)} print("BD-SET " + !!a.hello().setName)`], await sign(job));
      return /BD-SET false/.test(set.output) ? "정상. 덤프하는 동안 쓰기 정지" : "정상";
    },
    async save(job, { dir, phase }) {
      const { base, call: how } = await call(job), file = path.join(dir, "all.archive.gz"), tool = await dump(job);
      await phase("dump");
      const go = (more: string[]) => fetchTo(job, [tool, ...base, "--archive", ...more], file, "mongodump가 실패함.", [pack()], how);
      // Only a replica set keeps the log that makes everything of the same moment.
      await go(["--oplog"]).catch(async (e: Error) => {
        check();
        if (!alone.test(e.message)) throw e;
        const shell = await mongosh(job).catch(() => { throw new Error("복제 세트가 아니면 쓰기를 멈추고 백업해야 해서 mongosh 프로그램 필요"); });
        await hold(job, [shell, "--nodb", "--quiet", "--eval", still(job)], "쓰기를 멈추지 못함.", () => go([]).then(() => {}), await sign(job));
      });
      await phase("verify");
      const { first, last } = await readGz(file);
      if (first.readUInt32LE(0) !== 0x8199e26d || last.readUInt32LE(last.length - 4) !== 0xffffffff) throw new Error("덤프가 끝까지 만들어지지 않음");
    },
  };
})();

// ---- Databases that write their backup to a file on their own computer first.

const away = (job: Job) => viaOf(job) !== "local";
// How a path is written there.
const pathOf = (job: Job) => ((away(job) ? winThere(job) && !job.container : windows) ? path.win32 : path.posix);

// Copies a file from there. Gives back the checksum of the original.
async function take(job: Job, there: string, target: string, call?: Call): Promise<string> {
  const sum = createHash("sha256");
  if (!away(job)) {
    const { size } = await fs.stat(there);
    let done = 0;
    const stop = signal();
    await pipeline(createReadStream(there, { highWaterMark: 1024 * 1024 }).on("data", (part) => { sum.update(part); count((done += part.length), size); }), createWriteStream(target), ...(stop ? [{ signal: stop }] : []));
  } else {
    await fetchTo(job, cat(job, there), target, "만든 백업 파일을 가져오지 못함.", [], call);
    return lines(await ask(job, sumOf(job, there), "원본을 확인하지 못함.", call))[0].split(/\s/)[0].replace(/^\\/, "");
  }
  return sum.digest("hex");
}
async function same(files: Map<string, string>) {
  let done = 0;
  for (const [file, right] of files) {
    if (right !== await hash(file)) throw new Error("가져온 파일이 원본과 다름");
    count(++done, files.size, "files");
  }
}
const LEFT = "서버에 남은 백업 파일을 지우지 못함.";
async function drop(job: Job, folder: string, mark: string, call?: Call) {
  if (away(job)) return void await ask(job, dropThere(job, folder, mark), LEFT, call);
  for (const name of await fs.readdir(folder)) if (name.startsWith(mark)) await fs.rm(path.join(folder, name), { force: true });
}

const mssql: Way = (() => {
  const text = (s: string) => `N'${s.replaceAll("'", "''")}'`;
  const run = async (job: Job, sql: string, what: string) => {
    const { user, password } = await login(job);
    const own = !job.container && !password; // the account of Windows
    const tool = await program(job, ["/opt/mssql-tools18/bin/sqlcmd", "/opt/mssql-tools/bin/sqlcmd", "sqlcmd"]);
    const server = `${job.instance && !job.container ? `.\\${job.instance}` : "localhost"}${job.dbPort ? `,${job.dbPort}` : ""}`;
    const trust = lines((await said(job, [tool, "-?"])).output).some((l) => /\bC\b.*[Tt]rust/.test(l)); // it does not matter who the server is: it is on the same computer
    return lines(await ask(job, [tool, "-S", server, ...(own ? ["-E"] : ["-U", user]), ...(trust ? ["-C"] : []), "-b", "-r", "1", "-h", "-1", "-W", "-w", "2000", "-Q", `SET NOCOUNT ON; ${sql}`], what, own ? undefined : { secret: ["SQLCMDPASSWORD", password] }));
  };
  const list = (job: Job) => run(job, "SELECT name FROM sys.databases WHERE state = 0 AND name <> 'tempdb' AND source_database_id IS NULL ORDER BY database_id", "로그인할 수 없음.");
  return {
    async test(job) {
      await list(job);
      const [able] = await run(job, "SELECT IS_SRVROLEMEMBER('sysadmin')", "");
      if (able !== "1") throw new Error("전체를 백업할 권한이 없는 계정. sysadmin 권한 필요");
      return "정상";
    },
    async save(job, { dir, phase, id }) {
      await phase("dump");
      const names = await list(job);
      const [off] = await run(job, "SELECT COUNT(*) FROM sys.databases WHERE state <> 0", "");
      const [folder] = await run(job, "SELECT CAST(COALESCE(SERVERPROPERTY('InstanceDefaultBackupPath'), SERVERPROPERTY('InstanceDefaultDataPath')) AS nvarchar(1000))", "");
      const [edition] = await run(job, "SELECT CAST(SERVERPROPERTY('EngineEdition') AS int)", "");
      if (!folder || folder === "NULL") throw new Error("서버의 백업 폴더를 알 수 없음");
      const { join } = pathOf(job);
      const mark = `backup-dashboard-${id}-`;
      const tidy = () => drop(job, folder, mark), files = new Map<string, string>();
      await tidy();
      try {
        for (const [i, name] of names.entries()) {
          const there = join(folder, `${mark}${no2(i + 1)}.bak`), target = path.join(dir, `${no2(i + 1)}-${safe(name)}.bak`);
          count(i, names.length, "files");
          // A copy of its own: the order of other backups of the same server is not disturbed.
          await run(job, `BACKUP DATABASE [${name.replaceAll("]", "]]")}] TO DISK = ${text(there)} WITH COPY_ONLY, CHECKSUM, INIT, FORMAT${edition === "4" ? "" : ", COMPRESSION"}`, `"${name}" 백업이 실패함.`);
          await run(job, `RESTORE VERIFYONLY FROM DISK = ${text(there)} WITH CHECKSUM`, `"${name}" 백업 파일 검사가 실패함.`);
          files.set(target, await take(job, there, target));
          await tidy();
        }
      } finally {
        await always(() => tidy().catch(console.error));
      }
      await phase("verify");
      await same(files);
      if (Number(off)) return `꺼져 있는 데이터베이스 ${off}개는 빠짐`;
    },
  };
})();

const oracle: Way = (() => {
  // Its programs are set up for the account that Oracle was installed with.
  const unixThere = (job: Job) => viaOf(job) === "ssh" && !job.container && !winThere(job);
  const as = (job: Job, cmd: string[]): [string[], Call] => (unixThere(job) ? [["bash", "-lc", 'exec "$@"', "bash", ...cmd], { user: "oracle" }] : [cmd, {}]);
  const tool = async (job: Job, name: string, pdb?: string): Promise<(args: string[], call?: Call) => Promise<{ code: number; output: string }>> => {
    await meet(job);
    const inside = unixThere(job);
    const run = inside ? name : viaOf(job) === "local" ? await program(job, [name]) : name;
    return async (args, call = {}) => {
      const [cmd, own] = as(job, [...(inside && pdb ? ["env", `ORACLE_PDB_SID=${pdb}`] : []), run, ...args]);
      return said(job, cmd, { ...own, ...(!inside && pdb && { env: { ORACLE_PDB_SID: pdb } }), ...call });
    };
  };
  const query = async (job: Job, sql: string, pdb?: string) => {
    const { code, output } = await (await tool(job, "sqlplus", pdb))(["-S", "-L", "/", "as", "sysdba"], { input: `whenever sqlerror exit 7\nset heading off feedback off pages 0 lines 1000 trimspool on\n${sql};\nexit\n` });
    if (/executable file not found|command not found|ENOENT/i.test(output)) throw new Error("sqlplus 프로그램이 없음. 오라클 서버가 맞는지 확인 필요");
    if (code !== 0 || /ORA-\d+/.test(output)) throw new Error(/ORA-01017|ORA-01031/.test(output) ? "오라클 관리자(SYSDBA)로 연결할 권한이 없음" : /ORA-01034|ORA-27101/.test(output) ? "오라클 데이터베이스가 켜져 있지 않음" : `오라클에 연결할 수 없음. ${output.slice(-300)}`);
    return lines(output);
  };
  // The databases inside of it that are open. An older one has only itself.
  const parts = async (job: Job): Promise<(string | undefined)[]> => {
    if ((await query(job, "select cdb from v$database").catch(() => ["NO"]))[0] !== "YES") return [undefined];
    const all = await query(job, "select name from v$pdbs where open_mode = 'READ WRITE' and name <> 'PDB$SEED' order by con_id");
    if (!all.length) throw new Error("열려 있는 데이터베이스가 없음");
    // The setting that leads into one of them is not known everywhere.
    for (const pdb of all) if ((await query(job, "select sys_context('userenv', 'con_name') from dual", pdb))[0] !== pdb) throw new Error(`"${pdb}" 데이터베이스에 바로 연결할 수 없는 오라클 버전`);
    return all;
  };
  const HARMLESS = /ORA-(39127|39173|39181|44002)\b/; // a hook of an option that is not there, and hints
  const ERROR = /^(ORA|UDE|LRM)-\d+/;
  // Two lists of Workspace Manager that a new Oracle does not let SYS read. They matter only to who keeps versions of tables with it.
  const MAPS = /^ORA-31693: .*"WMSYS"\."WM\$(?:EXP|METADATA)_MAP".*\r?\nORA-29913: .*\r?\nORA-06598: .*$/gm;
  const unversioned = async (job: Job, pdb?: string) => (await query(job, "select (select count(*) from dba_wm_versioned_tables) + (select count(*) from dba_workspaces where workspace <> 'LIVE') from dual", pdb).catch(() => []))[0] === "0";
  return {
    async test(job) {
      await query(job, "select 1 from dual");
      const all = await parts(job);
      const { output } = await (await tool(job, "expdp"))(["help=y"]);
      if (!/Data Pump/i.test(output)) throw new Error("expdp 프로그램이 없음. 이 기능이 빠진 가벼운(lite) 오라클은 백업 불가");
      return all[0] ? `정상 (${all.join(", ")})` : "정상";
    },
    async save(job, { dir, phase, id }) {
      await phase("dump");
      const notes = new Set<string>(), mark = `backup_dashboard_${id}_`, own = as(job, [])[1], made = new Map<string, string>();
      for (const pdb of await parts(job)) {
        const [folder] = await query(job, "select directory_path from dba_directories where directory_name = 'DATA_PUMP_DIR'", pdb);
        if (!folder) throw new Error("오라클에 DATA_PUMP_DIR 폴더가 없음");
        // One that was cut off still works on in the server.
        const end = () => query(job, `begin for j in (select owner_name, job_name from dba_datapump_jobs where job_name = 'BD_${id.toUpperCase()}') loop begin dbms_datapump.stop_job(dbms_datapump.attach(j.job_name, j.owner_name), 1, 0); exception when others then null; end; begin execute immediate 'drop table "' || j.owner_name || '"."' || j.job_name || '" purge'; exception when others then null; end; end loop; end;\n/\nselect 1 from dual`, pdb);
        const tidy = async () => { await end(); await drop(job, folder, mark, own); };
        await tidy();
        try {
          const { code, output } = await (await tool(job, "expdp", pdb))(['"/ as sysdba"', "full=y", "directory=DATA_PUMP_DIR", `dumpfile=${mark}%U.dmp`, `logfile=${mark}log.txt`, "reuse_dumpfiles=y", "flashback_time=systimestamp", `job_name=BD_${id.toUpperCase()}`]);
          check();
          // What went wrong begins a line; what follows it only tells where.
          const skipped = output.search(MAPS) >= 0 && await unversioned(job, pdb);
          const rows = (skipped ? output.replace(MAPS, "") : output).split(/\r?\n/).filter((l) => !/^ORA-06512/.test(l));
          const errors = rows.filter((l) => ERROR.test(l));
          const at = rows.findIndex((l) => ERROR.test(l) && !HARMLESS.test(l));
          // The first line names the table, the ones right after it the cause.
          const last = rows.findIndex((l, i) => i > at && !ERROR.test(l));
          const bad = at >= 0 && rows.slice(at, last < 0 ? undefined : last).slice(0, 4).join(" ");
          if ((code !== 0 && code !== 5) || bad || !/successfully loaded\/unloaded/i.test(output)) throw new Error(`expdp가 실패함. ${bad || output.slice(-300)}`);
          if (skipped) notes.add("쓰지 않는 기능(Workspace Manager)의 내부 테이블을 건너뜀. 다른 테이블 데이터는 모두 들어 있음");
          if (errors.length) notes.add("오라클이 설치되지 않은 기능의 권한 일부를 건너뜀. 테이블 데이터는 모두 들어 있음");
          const files = away(job) ? lines(await ask(job, list(job, folder), "덤프 폴더를 읽을 수 없음.", own)) : await fs.readdir(folder);
          const dumps = files.filter((f) => f.toLowerCase().startsWith(mark) && /\.dmp$/i.test(f)).sort();
          if (!dumps.length) throw new Error("덤프는 만들어졌지만 서버의 덤프 폴더에 없음");
          const into = pdb ? path.join(dir, safe(pdb)) : dir;
          await fs.mkdir(into, { recursive: true });
          for (const file of dumps) {
            const target = path.join(into, `dump_${file.slice(mark.length)}`);
            made.set(target, await take(job, pathOf(job).join(folder, file), target, own));
          }
          // Goes through the dump as for bringing it back, and only writes down what it would do.
          const again = await (await tool(job, "impdp", pdb))(['"/ as sysdba"', "full=y", "directory=DATA_PUMP_DIR", `dumpfile=${mark}%U.dmp`, `logfile=${mark}check.txt`, `sqlfile=${mark}check.sql`, `job_name=BD_${id.toUpperCase()}`]);
          check();
          if (again.code !== 0) throw new Error(`만든 덤프 검사가 실패함. ${again.output.slice(-300)}`);
        } finally {
          await always(() => tidy().catch(console.error));
        }
      }
      await phase("verify");
      await same(made);
      return [...notes].join(". ");
    },
  };
})();

// Fetches a folder that nobody changes any more: once to keep it, and once more only to compare.
async function takeFolder(job: Job, target: string, cmd: string[]) {
  const [sum, again] = [createHash("sha256"), createHash("sha256")], tar = new Tar(), twin = `${target}.again`;
  const listen = new Transform({ transform(part: Buffer, _, done) { sum.update(part); done(null, part); } });
  const only = new Transform({ transform(part: Buffer, _, done) { again.update(part); done(); } });
  await fetchTo(job, cmd, target, "만든 백업을 가져오지 못함.", [listen, tar, pack()]);
  try {
    await fetchTo(job, cmd, twin, "원본을 확인하지 못함.", [only]);
  } finally {
    await fs.rm(twin, { force: true });
  }
  if (again.digest("hex") !== sum.digest("hex")) throw new Error("가져온 파일이 원본과 다름");
  return tar;
}

const elasticsearch: Way = (() => {
  type Api = <T>(method: string, at: string, body?: unknown, missing?: true) => Promise<T>;
  const reached = async (job: Job): Promise<Api> => {
    const { user, password } = await login(job), curl = await program(job, ["curl"]);
    const input = password ? `user = "${`${user}:${password}`.replace(/["\\]/g, "\\$&")}"\n` : "";
    const go = async (base: string, method: string, at: string, body?: unknown) => {
      const { code, output } = await said(job, [curl, "-sS", "-k", "-K", "-", "-X", method, ...(body ? ["-H", "Content-Type: application/json", "-d", JSON.stringify(body)] : []), "-w", "\\n%{http_code}", `${base}/${at}`], { input });
      const end = output.lastIndexOf("\n");
      return { code, status: Number(output.slice(end + 1)), text: output.slice(0, Math.max(end, 0)) };
    };
    const port = job.dbPort ?? 9200;
    let base = "", last = { code: 0, status: 0, text: "" };
    for (const one of [`https://localhost:${port}`, `http://localhost:${port}`]) {
      last = await go(one, "GET", "");
      if (last.code === 0) { base = one; break; }
    }
    if (!base) throw new Error(`Elasticsearch가 응답하지 않음. ${last.text.slice(-200)}`);
    if (last.status === 401 || last.status === 403) throw new Error("로그인할 수 없음. 계정 또는 비밀번호 문제");
    return async <T>(method: string, at: string, body?: unknown, missing?: true) => {
      const { code, status, text } = await go(base, method, at, body);
      if (missing && status === 404) return {} as T;
      if (code !== 0 || status >= 300) {
        const why = (() => { try { const { error } = JSON.parse(text); return error?.root_cause?.[0]?.reason ?? error?.reason; } catch { return ""; } })();
        throw new Error(`Elasticsearch가 거절함. ${why || text.slice(-300)}`);
      }
      return (text ? JSON.parse(text) : {}) as T;
    };
  };
  // It only writes to folders that its own settings allow.
  const home = async (api: Api) => {
    const { nodes } = await api<{ nodes?: Record<string, { settings?: { path?: { repo?: string | string[] } } }> }>("GET", "_nodes/_local/settings");
    const repo = [Object.values(nodes ?? {})[0]?.settings?.path?.repo].flat()[0];
    if (!repo) throw new Error("elasticsearch.yml에 path.repo 설정이 없음. Elasticsearch가 백업을 만들 폴더를 정하는 설정");
    return repo.replace(/[\\/]+$/, "");
  };
  return {
    async test(job) {
      const repo = await home(await reached(job));
      return `정상 (${repo})`;
    },
    async save(job, { dir, phase, id }) {
      const api = await reached(job), name = `backup-dashboard-${id}`, repo = `_snapshot/${name}`;
      const folder = `${await home(api)}${pathOf(job).sep}${name}`;
      const tidy = async () => {
        await api("DELETE", `${repo}/all`, undefined, true);
        await api("DELETE", repo, undefined, true);
        if (away(job)) await ask(job, dropFolder(job, folder), LEFT);
        else await fs.rm(folder, { recursive: true, force: true, maxRetries: 3 });
      };
      await phase("dump");
      await tidy();
      try {
        await api("PUT", repo, { type: "fs", settings: { location: folder, compress: true } });
        const { snapshot } = await api<{ snapshot: { state: string; shards: { failed: number; total: number } } }>("PUT", `${repo}/all?wait_for_completion=true`, { indices: "*", include_global_state: true });
        if (snapshot.state !== "SUCCESS" || snapshot.shards.failed) throw new Error(`스냅샷이 끝까지 만들어지지 않음 (${snapshot.state}, 실패한 조각 ${snapshot.shards.failed}개)`);
        await phase("fetch");
        if (away(job)) {
          const file = path.join(dir, "snapshot.tar.gz"), tar = await takeFolder(job, file, tarOf(job, folder));
          await phase("verify");
          await readTar(file, tar);
        } else {
          const file = path.join(dir, "snapshot.zip"), files = await zipFolder(folder, file, [], false);
          await phase("verify");
          await readZip(file, { count: files });
        }
      } finally {
        await always(() => tidy().catch(console.error));
      }
    },
  };
})();

const cassandra: Way = (() => {
  const data = (job: Job) => job.remotePath || "/var/lib/cassandra/data";
  const tool = (job: Job) => program(job, ["nodetool", "/opt/cassandra/bin/nodetool"]);
  const only = async (job: Job) => { await meet(job); if (away(job) ? winThere(job) && !job.container : windows) throw new Error("윈도우에 설치한 Cassandra는 지원하지 않음"); };
  return {
    async test(job) {
      await only(job);
      const state = await ask(job, [await tool(job), "status"], "Cassandra가 응답하지 않음.");
      await ask(job, ["test", "-d", `${data(job)}/system_schema`], "연결됐지만 데이터 폴더가 없음. 위치 문제");
      const nodes = lines(state).filter((l) => /^[UD][NLJM]\s/.test(l)).length;
      return nodes > 1 ? `정상. 서버 ${nodes}대 중 이 서버의 데이터만 백업` : "정상";
    },
    async save(job, { dir, phase, id }) {
      await only(job);
      const run = await tool(job), tag = `backup-dashboard-${id}`, file = path.join(dir, "data.tar.gz");
      const tidy = () => ask(job, [run, "clearsnapshot", "-t", tag], "서버에 남은 스냅샷을 지우지 못함.").then(() => {});
      await phase("dump");
      await tidy();
      try {
        await ask(job, [run, "snapshot", "-t", tag], "nodetool snapshot이 실패함.");
        await phase("fetch");
        const tar = await takeFolder(job, file, shell('cd "$1" && find . -type f -path "*/snapshots/$2/*" -print0 | sort -z | COPYFILE_DISABLE=1 tar --null -T - -cf -', data(job), tag));
        if (!tar.files) throw new Error("스냅샷에 파일이 없음. 데이터 폴더 위치 문제");
        await phase("verify");
        await readTar(file, tar);
      } finally {
        await always(() => tidy().catch(console.error));
      }
    },
  };
})();

// ---- SQLite is only a file. It is saved with its own way to copy itself, by somebody else: a big one would hold up the whole program.

const LITE = "SQLite format 3\0";
const COPY = `const { parentPort, workerData } = require("node:worker_threads"); process.removeAllListeners("warning"); process.on("warning", () => {});
const { DatabaseSync, backup } = require("node:sqlite");
(async () => {
  const from = new DatabaseSync(workerData.from, { readOnly: true });
  from.exec("PRAGMA busy_timeout = 60000");
  await backup(from, workerData.to, { rate: 2147483647 });
  from.close();
  const made = new DatabaseSync(workerData.to);
  made.exec("PRAGMA journal_mode = DELETE");
  const said = made.prepare("PRAGMA integrity_check").all().map((r) => Object.values(r)[0]);
  made.close();
  parentPort.postMessage(said.length === 1 && said[0] === "ok" ? "" : "깨진 곳이 있음: " + said.slice(0, 3).join(", "));
})().catch((e) => parentPort.postMessage(e.message));`;
async function isLite(file: string) {
  const open = await fs.open(file, "r").catch((e: NodeJS.ErrnoException) => { throw new Error(`파일을 읽을 수 없음: ${file} (${e.code})`); });
  try {
    return (await open.read(Buffer.alloc(16), 0, 16, 0)).buffer.toString("latin1") === LITE;
  } finally {
    await open.close();
  }
}
// The file itself, or all that are in the folder.
export async function liteFiles(at: string): Promise<{ file: string; name: string }[]> {
  const found = await fs.stat(at).catch((e: NodeJS.ErrnoException) => { throw new Error(e.code === "ENOENT" ? "파일이나 폴더가 없음" : `열 수 없음. (${e.code})`); });
  if (!found.isDirectory()) {
    if (!(await isLite(at))) throw new Error("SQLite 파일이 아님");
    return [{ file: at, name: path.basename(at) }];
  }
  const all: { file: string; name: string }[] = [];
  const folders = [""];
  while (folders.length) {
    check();
    const folder = folders.pop()!;
    for (const e of await fs.readdir(path.join(at, folder), { withFileTypes: true })) {
      const name = path.join(folder, e.name);
      if (e.isDirectory()) folders.push(name);
      else if (e.isFile() && await isLite(path.join(at, name))) all.push({ file: path.join(at, name), name });
    }
  }
  if (!all.length) throw new Error("폴더 안에 SQLite 파일이 없음");
  return all;
}
const sqlite: Way = {
  async test(job) {
    const all = await liteFiles(job.source);
    return all.length > 1 ? `정상 (파일 ${all.length}개)` : "정상";
  },
  async save(job, { dir, phase }) {
    await phase("dump");
    const all = await liteFiles(job.source), stop = signal();
    for (const [i, { file, name }] of all.entries()) {
      check();
      count(i, all.length, "files");
      const to = path.join(dir, name);
      await fs.mkdir(path.dirname(to), { recursive: true });
      const worker = new Worker(COPY, { eval: true, workerData: { from: file, to } });
      const end = () => void worker.terminate();
      stop?.addEventListener("abort", end, { once: true });
      const wrong = await new Promise<string>((done, no) => worker.once("message", done).once("error", no).once("exit", () => done("중간에 멈춤")));
      stop?.removeEventListener("abort", end);
      await worker.terminate();
      check();
      if (wrong) throw new Error(`"${name}" 파일을 백업하지 못함. ${wrong}`);
    }
    await phase("verify");
  },
};

export const WAYS: Record<Database, Way> = { oracle, postgres, mssql, mongodb, mysql: mysql(["mysqldump"], ["mysql"]), mariadb: mysql(["mariadb-dump", "mysqldump"], ["mariadb", "mysql"]), redis, sqlite, elasticsearch, cassandra };
