// Check text before JSX, HTML, CSS or a translation loader can decode a separator.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve(import.meta.dirname, "..");
const dot = String.fromCodePoint(183);
const encoded = /&(?:amp;)*(?:middot|centerdot|#0*183|#x0*b7);|\\(?:u(?:00b7|\{0*b7\})|xb7|0{0,4}b7(?![\da-f]))/gi;
const legacy = String.raw`const legacyBreak = /(\s*${dot}\s*)/;`;

function hasSeparator(file, line) {
  // The translator also reads old messages. No other line is exempt.
  if (file === "src/lib/words.ts" && line === legacy) return false;
  const text = line.replace(encoded, dot);
  if (!text.includes(dot)) return false;
  return file !== "src/i18n/ca.json" || text.replaceAll(new RegExp("(?<=[Ll])" + dot + "(?=[Ll])", "gu"), "").includes(dot);
}

// Guard the exceptions as well as literals, character references and escaped text.
for (const sample of [dot, "&" + "middot;", "&amp;" + "#183;", "&" + "#xB7;", "\\" + "u00b7", "\\" + "u{B7}", "\\" + "b7 "]) {
  assert(hasSeparator("src/example.tsx", "A " + sample + " B"));
}
assert(!hasSeparator("src/i18n/ca.json", "paral" + dot + "lel"));
assert(hasSeparator("src/i18n/ca.json", "paral" + dot + "lel " + dot + " text"));
assert(!hasSeparator("src/lib/words.ts", legacy));
assert(hasSeparator("src/lib/words.ts", legacy + dot));

const dirs = ["src", "public", "docs", "scripts"];
const files = fs.readdirSync(root, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name);
for (const dir of dirs) {
  for (const name of fs.readdirSync(path.join(root, dir), { recursive: true })) files.push(dir + "/" + name.replaceAll("\\", "/"));
}
for (const file of files) {
  if (!/\.(?:[cm]?[jt]sx?|html?|css|svg|md|json|ps1|sh|bat|command)$/i.test(file) || file === "package-lock.json" || file === "settings.json") continue;
  const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    if (!hasSeparator(file, line)) return;
    console.error(file + ":" + (i + 1) + " unexpected middle dot");
    process.exitCode = 1;
  });
}
