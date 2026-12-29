// Finds every Korean text the page can show, and says what a translation still lacks: node scripts/i18n.mjs [language]
// {0}, {1}… stand for what is filled in. The page looks a text up by its Korean, so a text that was changed has to be translated again.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.join(import.meta.dirname, "..", "src");
const korean = /[가-힣]/;
const NAMES = { quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'" };
// As JSX does: lines are joined with a space, and what is around them goes.
const jsxText = (raw) => {
  const lines = raw.replace(/&(\w+);/g, (all, name) => NAMES[name] ?? all).split(/\r?\n/);
  return lines.map((l, i) => (i ? l.trimStart() : l)).map((l, i) => (i < lines.length - 1 ? l.trimEnd() : l)).filter((l, i) => l || (lines.length === 1 && i === 0)).join(" ");
};

export function keys() {
  const found = new Map();
  const add = (text, file) => { const key = text.trim(); if (korean.test(key) && !found.has(key)) found.set(key, file); };
  for (const file of fs.readdirSync(root, { recursive: true }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("i18n")).sort()) {
    const sf = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n) => {
      if (ts.isStringLiteralLike(n)) add(n.text, file);
      else if (ts.isTemplateExpression(n)) add(n.head.text + n.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(""), file);
      else if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
        let text = "", count = 0;
        const end = () => { add(text, file); text = ""; count = 0; };
        for (const c of n.children) {
          if (ts.isJsxText(c)) text += jsxText(c.text);
          else if (ts.isJsxExpression(c)) { if (c.expression) text += ts.isStringLiteralLike(c.expression) ? c.expression.text : `{${count++}}`; }
          else end();
        }
        end();
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return found;
}

if (process.argv[1] === import.meta.filename) {
  const all = keys();
  const only = process.argv[2];
  for (const f of fs.readdirSync(path.join(root, "i18n")).filter((f) => f.endsWith(".json") && (!only || f === `${only}.json`))) {
    const have = JSON.parse(fs.readFileSync(path.join(root, "i18n", f), "utf8"));
    const missing = [...all.keys()].filter((k) => !(k in have));
    const old = Object.keys(have).filter((k) => !all.has(k));
    const holes = Object.entries(have).filter(([k, v]) => [...k.matchAll(/\{\d\}/g)].some(([h]) => !v.includes(h))).map(([k]) => k);
    console.log(`${f}: ${all.size - missing.length}/${all.size}, out of date ${old.length}, placeholders missing ${holes.length}`);
    if (only) console.log(missing.join("\n"), holes.length ? `\n-- placeholders\n${holes.join("\n")}` : "");
  }
}
