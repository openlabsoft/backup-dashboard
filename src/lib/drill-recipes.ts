import { createHash } from "node:crypto";
import { check, count, signal, sleep } from "./cancel";
import { type Box, Undone } from "./drill-box";
import { type Boxed, type DockFacts, PLAIN } from "./drill-kinds";

// How each program is put up in a container, gets its backup and is looked at. One more program is one more entry here and its name in drill-kinds.ts; what goes in is prepared in drill-pack.ts.
export type Recipe = {
  versions: RegExp; // what a version must look like: it becomes part of a name and of an address
  image: (version: string) => string;
  env?: Record<string, string>;
  extra: number; // bytes that are downloaded beside the image
  room: (size: number) => number; // in Docker, for a backup of this size once it is unpacked
  prepare?: (box: Box, arch: string) => Promise<void>;
  boot: (box: Box) => Promise<void>;
  look: (box: Box) => Promise<DockFacts>;
  settle?: (box: Box) => Promise<void>; // when it stays: it is laid out so that SERVE can put its program up for people, with the accounts and rights it had
  live?: Live;
};
// How a container that was left is switched on. SERVE is a script in it that gets the address people use, like 127.0.0.1:3000, and its number of the process is in /bd/pid.
export const SERVE = "/bd/serve.sh";
export type Live = { good: string; line: string[] }; // good: says whether it answers; line: the program in there that joins its input and output to the port of the program
const script = (box: Box, text: string) => box.sh(`printf '%s' "$1" > ${SERVE}`, [text]);

const last = (text: string) => text.trim().split("\n").at(-1)?.trim() ?? "";

// ---- Gitea ----

const GITEA = "env HOME=/bd/home GITEA_WORK_DIR=/bd/work GITEA_CUSTOM=/bd/work/custom su-exec git";
const gitea: Recipe = {
  versions: /^\d+\.\d+\.\d+(-rc\d+)?$/,
  image: (version) => `gitea/gitea:${version}`,
  extra: 0,
  room: (size) => size * 1.2, // the database is made again from its text
  async boot(box) {
    const { sql = "", db = "" } = box.spec.options;
    await box.sh("mkdir -p /bd/home /bd/work && chown -R git:git /bd");
    if (sql) {
      const { code } = await box.ask('mkdir -p "$(dirname "$2")" && rm -f "$2" && chown git:git "$(dirname "$2")" && su-exec git sqlite3 -bail "$2" < "$1" > /bd/sql.log 2>&1', [sql, db]);
      if (code !== 0) throw new Error(`데이터베이스를 되살리지 못함. ${await why(box, "/bd/sql.log", "head")}`.trim());
    }
    await box.ask(`exec ${GITEA} gitea web -c /bd/conf/app.ini > /bd/gitea.log 2>&1`, [], { back: true });
    await until(box, "curl -fsS -o /dev/null --max-time 5 http://127.0.0.1:3000/api/healthz", "pgrep -x gitea > /dev/null", async () => `Gitea가 켜지지 않음. ${await why(box, "/bd/gitea.log")}`.trim());
  },
  async look(box) {
    const { db = "", repos = "" } = box.spec.options;
    await box.sh("curl -fsS -o /dev/null --max-time 30 http://127.0.0.1:3000/"); // a page, not only the sign of life
    const users = Number(last(await box.sh('su-exec git sqlite3 -readonly "$1" "select count(*) from user where type = 0"', [db])));
    let all = 0;
    const bad: string[] = [];
    const { code } = await box.ask(`
      su-exec git sqlite3 -readonly "$1" "select u.lower_name || '/' || r.lower_name from repository r join user u on u.id = r.owner_id" > /bd/repos.txt || exit 3
      echo "ALL $(wc -l < /bd/repos.txt)"
      while IFS= read -r one; do
        if [ ! -d "$2/$one.git" ]; then echo "NONE $one"
        elif HOME=/bd/home su-exec git git --git-dir "$2/$one.git" fsck --connectivity-only --no-dangling --no-progress > /dev/null 2>&1 < /dev/null; then echo "OK"
        else echo "BAD $one"; fi
      done < /bd/repos.txt`, [db, repos], { line: seen((text) => {
      if (text.startsWith("ALL ")) all = Number(text.slice(4));
      else if (/^(NONE|BAD) /.test(text)) bad.push(text.replace(/^\w+ /, ""));
    }, () => all) });
    if (code !== 0) throw new Error("저장소 목록을 읽지 못함");
    if (bad.length) throw new Error(`저장소 ${all}개 중 ${bad.length}개가 없거나 깨짐: ${bad[0]}`);
    return { repos: all, users };
  },
  async settle(box) {
    await box.sh("pkill -x gitea; for n in $(seq 60); do pgrep -x gitea > /dev/null || exit 0; sleep 0.5; done; exit 1");
    await script(box, `sed -i "s#^ROOT_URL = .*#ROOT_URL = http://$1/#" /bd/conf/app.ini\necho $$ > /bd/pid\nexec ${GITEA} gitea web -c /bd/conf/app.ini > /bd/gitea.log 2>&1\n`);
  },
  live: { good: "curl -fsS -o /dev/null --max-time 5 http://127.0.0.1:3000/api/healthz", line: ["nc", "127.0.0.1", "3000"] },
};
// Counts what a script says, one line for each thing it looked at.
function seen(take: (text: string) => void, all: () => number) {
  let done = -1;
  return (text: string) => { take(text); done++; if (all()) count(done, all(), "files", { share: done / all() }); };
}

// The last thing a program complained about, without the time and the place in its source.
async function why(box: Box, file: string, pick: "head" | "tail" = "tail") {
  const { output } = await box.ask('grep -a "\\[[FE]\\]\\|[Ee]rror\\|fail" "$1" | "$2" -n 1; true', [file, pick]);
  return last(output).replace(/^.*\[[FE]\]\s*/, "").slice(0, 200);
}
// Waits until `good` holds, for as long as `alive` does.
async function until(box: Box, good: string, alive: string, problem: () => Promise<string>) {
  for (let n = 0; ; n++) {
    if ((await box.ask(good)).code === 0) return;
    if (n > 2 && (await box.ask(alive)).code !== 0) throw new Error(await problem());
    await sleep(1000);
  }
}

// ---- Perforce ----

// What the server complained about, without what it only tells on its way.
const fault = (text: string) => last(text.split("\n").filter((one) => !/^\s*(Recovering|Perforce (server|db files)|Using the|Dumping|MD5|\.\.\.|Validating|$)/.test(one)).join("\n")).slice(0, 200);

// The maker has no image of the server. Its program comes from the maker when it is needed, and is never kept or handed on.
export const P4_FROM = process.env.BACKUP_P4_FROM ?? "https://cdist2.perforce.com/perforce";
const P4_SIZE = 32 * 1024 * 1024; // both programs, about
const ROOT = '"$1"';
const P4 = "HOME=/bd p4 -p 127.0.0.1:1666 -u backup-dashboard -c backup-dashboard";
// They would lock this program out, or begin things that were meant for the real server.
const ASIDE = ["protect", "user", "user.rp", "config", "trigger", "ldap", "server", "svrview", "ticket", "ticket.rp", "group", "haveg", "nameval"];

// Without a license a server with more than 1000 files starts only with at most 20 workspaces and 5 people. The workspaces all go: they are not needed, and who used an old one here would overwrite the real files on the own PC.
const CLIENTS = String.raw`perl -ne 'if (/^\@(\w\w)\@ /) { $on = /^\@pv\@ \d+ \@db\.domain\@ \@(?:[^@]|\@\@)*\@ 99 / } if ($on) { s/^\@pv\@/\@dv\@/; print }'`;
// Of the people the 5 that were there last, and first one who may do everything. Those without a password of their own, where something else than the server looked at it, could not sign in.
const PEOPLE = String.raw`
open my $p, "<", "/bd/protect.txt"; my %super; while (<$p>) { $super{$1} = 1 if /^\@pv\@ \d+ \@db\.protect\@ \d+ 0 \@((?:[^@]|\@\@)*)\@ \@(?:[^@]|\@\@)*\@ 255 / }
local $/; open my $f, "<", "/bd/user.txt"; my $all = <$f>; my @rows;
while ($all =~ /^(\@pv\@ \d+ \@db\.user\@ .*?\n)(?=\@\w\w\@ |\z)/msg) {
  my $row = $1; my @f; my $left = $row; while ($left =~ /\G\s*(?:\@((?:[^@]|\@\@)*)\@|(\S+))/gc) { push @f, defined $1 ? $1 : $2 }
  my ($name, $seen, $word, $type, $auth) = @f[3, 7, 9, 13, 17]; push @rows, { row => $row, name => $name, seen => $seen || 0, can => !($type || $auth) && ($word ne "" || !$ARGV[0]) };
}
my @can = sort { $b->{seen} <=> $a->{seen} } grep { $_->{can} } @rows; my ($first) = grep { $super{$_->{name}} } @can;
my @stay = grep { defined } ($first, grep { !$first || $_ != $first } @can)[0..4]; my %stay = map { $_->{name} => 1 } @stay;
open my $o, ">", "/bd/users.out"; for (@rows) { next if $stay{$_->{name}}; (my $r = $_->{row}) =~ s/^\@pv\@/\@dv\@/; print $o $r } close $o;
open my $a, ">", "/bd/accounts"; for (@stay) { (my $n = $_->{name}) =~ s/\@\@/@/g; print $a "$n\n" } close $a;
`;
// Stops the server and waits for its end.
const HALT = `for p in /proc/[0-9]*; do case "$(tr '\\0' ' ' < "$p/cmdline" 2> /dev/null)" in "p4d -r"*) kill "\${p#/proc/}";; esac; done; for n in $(seq 120); do grep -a -l '^p4d' /proc/[0-9]*/cmdline > /dev/null 2>&1 || exit 0; sleep 0.5; done; exit 1`;
// Since 2025 a server where nothing else was set asks everybody for a strong password and knows nobody new. What was not set when the backup was made meant this.
const MEANT = { security: "0", "run.users.authorize": "0" };
const LOOSE = Object.entries({ ...MEANT, "dm.user.noautocreate": "0" }).map(([name, value]) => `-v ${name}=${value}`).join(" "); // in the test nobody but this program is there
const BACK = ["user", "user.rp", "protect", "group"];
const RULES = /^(?:[^:=\n]*:\s*)?((?:security|dm\.user\.[a-z]+|dm\.protects\.[a-z.]+|dm\.password\.[a-z]+|run\.users\.authorize))\s*=\s*(\w+)/gm;

async function bring(from: string, name: string, seen: (bytes: number) => void): Promise<Buffer> {
  const stop = signal();
  const answer = await fetch(`${from}/${name}`, { ...(stop && { signal: stop }) }).catch(() => null);
  check();
  if (!answer) throw new Undone("퍼포스 공식 사이트에서 내려받지 못함");
  if (!answer.ok || !answer.body) throw new Undone(answer.status === 404 ? "퍼포스 공식 사이트에 없는 버전" : `퍼포스 공식 사이트에서 내려받지 못함 (${answer.status})`);
  const parts: Uint8Array[] = [];
  try { for await (const part of answer.body as unknown as AsyncIterable<Uint8Array>) { parts.push(part); seen(part.length); } } catch { check(); throw new Undone("퍼포스 공식 사이트에서 내려받지 못함"); }
  return Buffer.concat(parts);
}

const perforce: Recipe = {
  versions: /^20\d\d\.\d$/,
  image: () => "debian:12-slim",
  env: { P4CHARSET: "", PATH: "/bd/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" },
  extra: P4_SIZE,
  room: (size) => size * 2, // the database grows when it is made again
  async prepare(box, arch) {
    const from = `${P4_FROM}/r${box.spec.version.slice(2)}/bin.linux26${arch === "arm64" ? "aarch64" : "x86_64"}`;
    let done = 0;
    const sums = (await bring(from, "SHA256SUMS", () => {})).toString("latin1");
    const items = [];
    for (const name of ["p4d", "p4"]) {
      const data = await bring(from, name, (bytes) => { done += bytes; count(done, Math.max(done, P4_SIZE), "bytes", { share: 0.9 + 0.1 * Math.min(1, done / P4_SIZE) }); });
      const sum = createHash("sha256").update(data).digest("hex");
      if (!sums.split("\n").some((line) => line.toLowerCase().startsWith(sum) && line.trim().replace(/^.*[\s*/]/, "") === name)) throw new Undone("내려받은 퍼포스 파일의 검사 값이 다름");
      items.push({ name: `bd/bin/${name}`, size: data.length, data, run: true as const });
    }
    await box.putItems([{ name: "bd", size: 0, folder: true }, { name: "bd/bin", size: 0, folder: true }, ...items]);
  },
  async boot(box) {
    const { root = "", checkpoint = "", fold = "", crlf = "" } = box.spec.options, given = [root, checkpoint, fold ? "-C1" : "-C0"];
    await box.sh(`mkdir -p ${ROOT} && rm -rf ${ROOT}/license ${ROOT}/server.id ${ROOT}/server.locks`, given);
    // On Windows the lines in these end in two signs. They are turned into what Linux expects.
    if (crlf) await box.sh(`find ${ROOT} -type f -name '*,v' -exec sed -i 's/\\r$//' {} +`, given);
    // A server can have been told to treat capital letters otherwise than its system does. What was backed up says so.
    const cased = async (order: string, before: string) => {
      const first = await box.ask(order, given), other = first.code === 0 ? undefined : /flags are [^(]*\((-C[01])\)/.exec(first.output)?.[1];
      if (!other || other === given[2]) return first;
      given[2] = other;
      await box.sh(before, given);
      return box.ask(order, given);
    };
    if (checkpoint) {
      const { code, output } = await cased(`p4d -r ${ROOT} "$3" -z -jr "$2" 2>&1`, `rm -f ${ROOT}/db.*`);
      if (code !== 0) throw new Error(`체크포인트를 되살리지 못함. ${fault(output)}`.trim());
    }
    // All that counts for a license goes first, as the server would not even open its database otherwise.
    await cased(`p4d -r ${ROOT} "$3" -jd /bd/domain.txt db.domain 2>&1`, "rm -f /bd/domain.txt");
    await box.sh(`${CLIENTS} /bd/domain.txt > /bd/clients.txt; [ ! -s /bd/clients.txt ] || p4d -r ${ROOT} "$3" -jr /bd/clients.txt > /dev/null 2>&1; rm -f /bd/domain.txt /bd/clients.txt
      p4d -r ${ROOT} "$3" -jd /bd/user.txt db.user > /dev/null 2>&1; grep -a -c '^@pv@ [0-9]* @db.user@' /bd/user.txt > /bd/users
      mkdir -p /bd/aside && for one in user user.rp; do [ ! -e ${ROOT}/"db.$one" ] || cp ${ROOT}/"db.$one" /bd/aside/; done
      sed 's/^@pv@/@dv@/' /bd/user.txt > /bd/gone.txt; p4d -r ${ROOT} "$3" -jr /bd/gone.txt > /dev/null 2>&1; rm -f /bd/user.txt /bd/gone.txt; true`, given);
    const up = await cased(`p4d -r ${ROOT} "$3" -xu 2>&1`, "true");
    if (up.code !== 0) throw new Error(`데이터베이스를 열지 못함. ${fault(up.output)}`.trim());
    const checked = await box.ask(`p4d -r ${ROOT} "$3" -xv 2>&1`, given);
    if (checked.code !== 0) throw new Error(`데이터베이스가 깨짐. ${fault(checked.output)}`.trim());
    // Where the files of the depots are, when it is not the folder of the server.
    const kept = (await box.ask(`p4d -r ${ROOT} "$3" -cshow 2>/dev/null`, given)).output;
    const depots = depotsIn(/server\.depot\.root\s*=\s*(.+)/.exec(kept)?.[1]?.replace(/\s*\((configure|default|-v)\).*$/, "").trim() ?? "", box.spec.options.source ?? "", root, given[2] === "-C1");
    Object.assign(box.spec.options, { cased: given[2], depots, rules: [...kept.matchAll(RULES)].map(([, name, value]) => `${name}=${value}`).join(" ") });
    await box.sh(`cd ${ROOT} && for one in ${ASIDE.join(" ")}; do if [ -e "/bd/aside/db.$one" ]; then rm -f "db.$one"; elif [ -e "db.$one" ]; then mv "db.$one" /bd/aside/; fi; done`, given);
    await box.ask(`exec p4d -r ${ROOT} "$3" -p 127.0.0.1:1666 ${LOOSE} -v server.depot.root="$4" -L /bd/p4d.log -J off > /bd/out.log 2>&1`, [...given, depots], { back: true });
    await until(box, `${P4} info > /dev/null 2>&1 || P4CHARSET=utf8 ${P4} info > /dev/null 2>&1`, "grep -a -l '^p4d' /proc/[0-9]*/cmdline > /dev/null 2>&1", async () => `퍼포스가 켜지지 않음. ${fault((await box.ask("tail -3 /bd/out.log; true")).output)}`.trim());
  },
  async look(box) {
    const given = [box.spec.options.root ?? ""];
    const charset = (await box.ask(`${P4} depots 2>&1`)).code === 0 ? "" : "P4CHARSET=utf8 "; // a server in Unicode mode wants to know
    const p4 = `${charset}${P4}`;
    const { code, output } = await box.ask(`${p4} -ztag -F '%type%|%name%' depots 2>&1`, given);
    if (code !== 0) throw new Error(`퍼포스가 답하지 않음. ${fault(output)}`.trim());
    const depots = output.split("\n").map((one) => one.trim().split("|")).filter(([type]) => /^(local|stream|spec)$/.test(type)).map(([, name]) => name);
    const changes = Number(last(await box.sh(`${p4} counter change`))) || 0, users = Number(last(await box.sh("cat /bd/users"))) || 0;
    let files = 0, bad = 0, first = "";
    for (const [n, depot] of depots.entries()) {
      count(n, depots.length, "files", { share: n / depots.length });
      files += Number(last((await box.ask(`${p4} -ztag -F '%fileCount%' sizes -s "//$1/..." 2>/dev/null; true`, [depot])).output)) || 0;
      // Every revision is read and its sum compared. Only what is wrong is said.
      const { output } = await box.ask(`${p4} verify -q "//$1/..." > /bd/verify.txt 2>&1; grep -a -c 'BAD!\\|MISSING!' /bd/verify.txt; grep -a -m 1 'BAD!\\|MISSING!' /bd/verify.txt; true`, [depot]);
      const [many, one = ""] = output.split("\n");
      bad += Number(many) || 0;
      first ||= one.replace(/ - .*$/, "");
    }
    if (bad) throw new Error(`버전 파일 ${bad}개가 없거나 깨짐: ${first.slice(0, 200)}`);
    return { files, changes, users };
  },
  // For people it is as it was: the same accounts, passwords and rights. What began things by itself stays aside.
  async settle(box) {
    const { root = "", cased = "-C0", depots = root, rules = "" } = box.spec.options, given = [root, cased];
    await box.sh(HALT);
    const count = async (name: string) => Number(last((await box.ask(`[ -e "/bd/aside/db.$3" ] || { echo 0; exit 0; }; mkdir -p /bd/peek && cp "/bd/aside/db.$3" /bd/peek/ && p4d -r /bd/peek "$2" -jd - "db.$3" 2> /dev/null | grep -a -c '^@pv@'; rm -rf /bd/peek; true`, [...given, name])).output)) || 0;
    const other = (await count("trigger")) + (await count("ldap")) > 0; // somebody else may have looked at the passwords
    await box.sh(`cd "$1" && for one in ${BACK.join(" ")}; do rm -f "db.$one"; [ ! -e "/bd/aside/db.$one" ] || mv "/bd/aside/db.$one" .; done
      p4d -r "$1" "$2" -jd /bd/user.txt db.user > /dev/null 2>&1; p4d -r "$1" "$2" -jd /bd/protect.txt db.protect > /dev/null 2>&1
      perl -e "$3" "$4" && { [ ! -s /bd/users.out ] || p4d -r "$1" "$2" -jr /bd/users.out > /dev/null 2>&1; }; done=$?
      rm -f /bd/user.txt /bd/protect.txt /bd/users.out; exit $done`, [...given, PEOPLE, other ? "yes" : ""]);
    // Nobody gets in who could not before: no new accounts, and nobody can give a first password to an account without one.
    const own = rules.split(" ").filter((one) => one && !/^dm\.user\.(noautocreate|setinitialpasswd)=/.test(one) && !(other && one.startsWith("security=")));
    const unset = Object.entries(MEANT).filter(([name]) => !own.some((one) => one.startsWith(`${name}=`)) && !(other && name === "security")).map(([name, value]) => `${name}=${value}`);
    const set = [...own, ...unset, "dm.user.noautocreate=2", "dm.user.setinitialpasswd=0", ...(other ? ["security=3"] : [])].map((one) => `-v ${one}`).join(" ");
    const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
    await script(box, `echo $$ > /bd/pid\nexec p4d -r ${quoted(root)} ${cased} -p 127.0.0.1:1666 ${set} -v server.depot.root=${quoted(depots)} -L /bd/p4d.log -J off > /bd/out.log 2>&1\n`);
  },
  live: { good: `${P4} info > /dev/null 2>&1 || P4CHARSET=utf8 ${P4} info > /dev/null 2>&1`, line: ["perl", "-e", 'use IO::Socket::INET; use IO::Select; my $s = IO::Socket::INET->new("127.0.0.1:1666") or exit 1; binmode STDIN; my $w = IO::Select->new($s, \\*STDIN); while (my @r = $w->can_read) { for my $r (@r) { my $n = sysread($r, my $b, 65536); if (!$n) { exit 0 if $r == $s; $w->remove($r); $s->shutdown(1); next } my $to = $r == $s ? \\*STDOUT : $s; my $at = 0; while ($at < $n) { my $m = syswrite($to, $b, $n - $at, $at); exit 0 unless $m; $at += $m } } }'] },
};
// A folder of its own for the depots is in the backup only when it lies in that of the server.
export function depotsIn(set: string, source: string, root: string, fold: boolean) {
  const plain = (s: string) => s.replaceAll("\\", "/").replace(/\/+$/, ""), key = (s: string) => (fold ? plain(s).toLowerCase() : plain(s));
  const wanted = plain(set), home = `${key(source)}/`;
  if (!wanted || key(wanted) === key(source)) return root;
  if (/^(\/|[a-z]:)/i.test(wanted) && !key(wanted).startsWith(home)) return "/bd/not-in-the-backup";
  const inside = (/^(\/|[a-z]:)/i.test(wanted) ? wanted.slice(home.length) : wanted).replace(/^\.\//, "");
  return inside.split("/").includes("..") ? "/bd/not-in-the-backup" : `${root}/${fold ? inside.toLowerCase() : inside}`;
}

// ---- Anything else ----

// It is unpacked on its way here, see drill-stream.ts. What arrived is counted.
const plain: Recipe = {
  versions: /^\d+\.\d+$/,
  image: (version) => `busybox:${version}`,
  extra: 0,
  room: (size) => size * 1.02,
  boot: async () => {},
  async look(box) {
    const { files = "0", size = "0" } = box.spec.options;
    const [many, bytes] = last(await box.sh("find /bd/files -type f -exec stat -c %s {} + | awk '{ n++; b += $1 } END { printf \"%d %.0f\\n\", n, b }'")).split(" ").map(Number);
    if (many !== Number(files) || bytes !== Number(size)) throw new Error("푼 파일의 개수나 용량이 백업과 다름");
    return { files: many };
  },
};

export const RECIPES: Record<Boxed, Recipe> = { gitea, perforce, [PLAIN]: plain };
