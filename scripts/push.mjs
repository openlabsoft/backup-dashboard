// Brings the one commit of this folder to origin/main: npm run push -- <the tests of what was changed>. With --try all but the push.
// It looks at what this commit changed and no more; the rest is for a public version, see AGENTS.md.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2), only = args.includes("--try"), tests = args.filter((one) => one !== "--try");
const git = (...words) => execFileSync("git", words, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1e8 }).trim();
const stop = (why) => { console.error(why); process.exit(1); };
const began = Date.now(), node = (file, ...words) => new Promise((done, no) => {
  const from = Date.now(), child = spawn(process.execPath, [file, ...words], { stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  for (const out of [child.stdout, child.stderr]) out.on("data", (text) => { said += text; });
  child.on("error", no).on("close", (code) => { console.log(`${path.basename(file)} ${((Date.now() - from) / 1000).toFixed(1)}s`); if (code) no(new Error(said.slice(-6000))); else done(); });
});
const text = () => node("scripts/check-text.mjs"), types = () => node("node_modules/typescript/bin/tsc", "--noEmit", "--incremental", "--tsBuildInfoFile", "push.tsbuildinfo");
const build = async () => { await node("node_modules/@swc/cli/bin/swc.js", "src/server", "src/lib", "--out-dir", "dist", "--strip-leading-paths", "--delete-dir-on-start"); await node("node_modules/vite/bin/vite.js", "build"); };
const test = async () => { if (tests.length) await node("--test", ...tests); };

// Files that only collect lines say nothing about each other.
const LISTS = /^(src\/i18n\/|docs\/|work\/|AGENTS\.md)/;
const changed = (from, to) => git("diff", "--name-only", "--no-renames", from, to).split("\n").filter((file) => file && !LISTS.test(file));
function usedBy(file) {
  if (!/\.[mc]?tsx?$/.test(file) || !fs.existsSync(file)) return [];
  return [...fs.readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"((?:@|\.{1,2})\/[^"]+)"/g)].map(([, to]) => path.posix.normalize(to.startsWith("@/") ? `src/${to.slice(2)}` : path.posix.join(path.posix.dirname(file), to)));
}
const bare = (file) => file.replace(/\.[mc]?tsx?$/, "");
const touches = (mine, theirs) => {
  const has = (all, used) => used.some((one) => all.some((file) => bare(file) === bare(one)));
  return mine.some((file) => theirs.includes(file) || has(theirs, usedBy(file))) || theirs.some((file) => has(mine, usedBy(file)) || tests.includes(file));
};

if (git("status", "--porcelain", "--untracked-files=no")) stop("There are changes that are not in the commit.");
for (let turn = 0; turn < 6; turn++) {
  git("fetch", "-q", "origin");
  const base = git("merge-base", "HEAD", "origin/main"), mine = changed(base, "HEAD"), theirs = changed(base, "origin/main");
  if (git("rev-list", "--count", `${base}..HEAD`) !== "1") stop("There has to be exactly one commit that is not in origin/main.");
  try { git("rebase", "-q", "origin/main"); } catch { try { git("rebase", "--abort"); } catch { /* it had ended by itself */ } stop("Another version changed the same lines: rebase by hand, then again."); }
  const last = Number(/^Version (\d+)/.exec(git("log", "-1", "--format=%s", "origin/main"))?.[1]), message = git("log", "-1", "--format=%B");
  if (!last || !/^Version \d+: /.test(message)) stop("The title has to be: Version <number>: <what was done>");
  const named = message.replace(/^Version \d+:/, `Version ${last + 1}:`);
  if (named !== message) git("commit", "-q", "--amend", "-m", named);
  try {
    if (!turn || touches(mine, theirs)) { await Promise.all([text(), types(), build()]); await test(); }
    else await Promise.all([text(), types()]); // what came meanwhile has nothing to do with it
  } catch (e) { stop(e.message); }
  const took = `${Math.round((Date.now() - began) / 1000)}s`;
  if (only) { console.log(`TRIED ${last + 1} ${took}`); process.exit(0); }
  try { git("push", "-q", "origin", "HEAD:main"); } catch (e) { if (/rejected|fetch first|non-fast-forward|cannot lock ref/i.test(String(e.stderr))) continue; stop(String(e.stderr)); }
  console.log(`PUSHED ${last + 1} ${took}`);
  process.exit(0);
}
stop("Others pushed all the time. Again later.");
