// Verifies every internal link in the built site resolves to a file. Run after build-pages.js.
"use strict";
const fs = require("fs"), path = require("path");
const BASE = "https://wangsheng190331-crypto.github.io/claude-settings-doctor/";
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith(".html")) files.push(p); } })(__dirname);
let bad = 0, n = 0;
for (const f of files) {
  const html = fs.readFileSync(f, "utf8");
  for (const m of html.matchAll(/href="([^"#]+)"/g)) {
    let u = m[1], target;
    if (u.includes("'")) continue; // href assembled in inline JS
    if (u.startsWith(BASE)) target = path.join(__dirname, u.slice(BASE.length));
    else if (/^(https?:|mailto:)/.test(u)) continue;
    else target = path.resolve(path.dirname(f), u);
    if (target.endsWith(path.sep) || !path.extname(target)) target = path.join(target, "index.html");
    n++;
    if (!fs.existsSync(target)) { bad++; console.log("BROKEN", path.relative(__dirname, f), "->", u); }
  }
}
const src = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const fix = Function("return " + src.match(/var FIX=(\{.*?\});/)[1])();
for (const v of new Set(Object.values(fix))) { n++; if (!fs.existsSync(path.join(__dirname, "fix", v, "index.html"))) { bad++; console.log("BROKEN FIX map ->", v); } }
console.log(`${files.length} html files, ${n} internal links, ${bad} broken`);
process.exit(bad ? 1 : 0);
