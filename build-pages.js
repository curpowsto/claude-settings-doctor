// Generates static SEO troubleshooting pages (fix/<slug>/index.html), fix/index.html, sitemap.xml, robots.txt.
// Run: node build-pages.js   (pure Node, no deps)
"use strict";
const fs = require("fs");
const path = require("path");

const BASE = process.env.SITE_BASE || "https://curpowsto.github.io/claude-settings-doctor/";
const REPO = "https://github.com/curpowsto/claude-settings-doctor";
const TODAY = new Date().toISOString().slice(0, 10);
const pages = require("./pages-content.js");

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const CSS = `:root{--bg:#0f1115;--fg:#e6e6e6;--mut:#9aa0a6;--card:#171a21;--bd:#2a2f3a;--acc:#d97757}
*{box-sizing:border-box}body{margin:0;font:16px/1.65 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:780px;margin:0 auto;padding:24px 16px 64px}h1{font-size:1.6rem;line-height:1.3}h2{font-size:1.15rem;margin-top:1.8em}
a{color:var(--acc)}code{background:#232833;padding:1px 4px;border-radius:3px;font-size:.92em}
pre{background:var(--card);border:1px solid var(--bd);border-radius:8px;padding:12px;overflow:auto;font:13px/1.5 ui-monospace,Consolas,monospace}
pre code{background:none;padding:0}.cta{display:inline-block;background:var(--acc);color:#fff;padding:10px 16px;border-radius:8px;font-weight:600;text-decoration:none;margin:8px 0}
.box{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:14px 16px;margin-top:24px}nav{font-size:.9rem;color:var(--mut)}footer{color:var(--mut);font-size:.85rem;margin-top:48px}
ul.rel li{margin:4px 0}table{border-collapse:collapse;width:100%;font-size:.92rem}th,td{border:1px solid var(--bd);padding:6px 8px;text-align:left;vertical-align:top}`;

function layout({ title, desc, canonical, body, jsonld }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="article">
<style>${CSS}</style>
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>` : ""}
</head>
<body>
<main>
<nav><a href="${BASE}">Claude Code Settings Doctor</a> › <a href="${BASE}fix/">Fixes</a></nav>
${body}
<div class="box"><strong>Check your whole file in 2 seconds.</strong> The free <a href="${BASE}">Settings Doctor</a> runs in your browser (nothing is uploaded) and flags this and ~30 other mistakes with line numbers.<br><a class="cta" href="${BASE}">Open the Settings Doctor →</a></div>
<div class="box"><strong>Running Claude Code unattended?</strong> The <em>Guardrail Kit</em> packages a tested setup: heartbeat loop (PowerShell + bash), budget circuit-breaker Stop hook, protected-paths PreToolUse hook, state.json memory and a hardened settings.json. <a class="cta" href="https://3831154629179.gumroad.com/l/kubetz" rel="noopener">Get the Guardrail Kit ($9) →</a></div>
<footer>Unofficial community guide, not affiliated with Anthropic. Verify against the <a href="https://code.claude.com/docs/en/settings" rel="nofollow">official settings docs</a>, <a href="https://code.claude.com/docs/en/permissions" rel="nofollow">permissions docs</a> and <a href="https://code.claude.com/docs/en/hooks" rel="nofollow">hooks docs</a>. Last reviewed ${TODAY}. <a href="${REPO}">Source &amp; corrections</a>.</footer>
</main>
</body>
</html>
`;
}

const out = path.join(__dirname, "fix");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const p of pages) {
  const url = `${BASE}fix/${p.slug}/`;
  const rel = pages.filter((q) => q.slug !== p.slug && (p.related || []).includes(q.slug));
  const body = `<h1>${esc(p.h1)}</h1>
${p.html}
${rel.length ? `<h2>Related fixes</h2><ul class="rel">${rel.map((q) => `<li><a href="${BASE}fix/${q.slug}/">${esc(q.h1)}</a></li>`).join("")}</ul>` : ""}`;
  const jsonld = p.faq
    ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: p.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }
    : { "@context": "https://schema.org", "@type": "TechArticle", headline: p.h1, dateModified: TODAY };
  fs.mkdirSync(path.join(out, p.slug), { recursive: true });
  fs.writeFileSync(path.join(out, p.slug, "index.html"), layout({ title: p.title, desc: p.desc, canonical: url, body, jsonld }));
}

const idx = `<h1>Claude Code settings.json, hooks &amp; permissions — fixes</h1>
<p>Short, tested answers to the most common reasons a Claude Code setting silently does nothing.</p>
<ul class="rel">${pages.map((p) => `<li><a href="${BASE}fix/${p.slug}/">${esc(p.h1)}</a> — ${esc(p.desc)}</li>`).join("\n")}</ul>`;
fs.writeFileSync(path.join(out, "index.html"), layout({ title: "Claude Code settings.json fixes — hooks, permissions, JSON errors", desc: "Troubleshooting guides for Claude Code settings.json: hooks not firing, permission rules ignored, BOM and trailing-comma errors.", canonical: `${BASE}fix/`, body: idx }));

const urls = [BASE, `${BASE}fix/`, ...pages.map((p) => `${BASE}fix/${p.slug}/`)];
fs.writeFileSync(path.join(__dirname, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod></url>`).join("\n")}\n</urlset>\n`);
fs.writeFileSync(path.join(__dirname, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${BASE}sitemap.xml\n`);
console.log(`built ${pages.length} fix pages + index, sitemap (${urls.length} urls), robots.txt`);
