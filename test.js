// Run: node test.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const D = require("./lint.js");

let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }
const codes = (r) => r.issues.map((i) => i.code);

t("valid minimal settings pass", () => {
  const r = D.lint(JSON.stringify({ permissions: { allow: ["Read"], deny: ["Bash(rm -rf /*)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo hi" }] }] } }));
  assert.strictEqual(r.ok, true, JSON.stringify(r.issues));
});
t("BOM detected", () => { assert.ok(codes(D.lint("﻿{}")).includes("bom")); });
t("trailing comma detected with line", () => {
  const r = D.lint('{\n  "permissions": {\n    "allow": ["Read",]\n  }\n}');
  const i = r.issues.find((x) => x.code === "trailing-comma");
  assert.ok(i); assert.strictEqual(i.line, 3);
});
t("comment detected", () => { assert.ok(codes(D.lint('{ // hi\n}')).includes("comment")); });
t("comment-like text inside string is fine", () => { assert.strictEqual(D.lint('{"env":{"URL":"https://x.y"}}').ok, true); });
t("unknown hook event with suggestion", () => {
  const r = D.lint(JSON.stringify({ hooks: { PretoolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "x" }] }] } }));
  const i = r.issues.find((x) => x.code === "unknown-hook-event");
  assert.ok(i && /PreToolUse/.test(i.fix));
});
t("missing hooks wrapper", () => {
  assert.ok(codes(D.lint(JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", type: "command", command: "x" }] } }))).includes("missing-hooks-wrapper"));
});
t("event at root", () => { assert.ok(codes(D.lint(JSON.stringify({ PreToolUse: [] }))).includes("event-at-root")); });
t("matcher case", () => {
  assert.ok(codes(D.lint(JSON.stringify({ hooks: { PreToolUse: [{ matcher: "bash", hooks: [{ type: "command", command: "x" }] }] } }))).includes("matcher-case"));
});
t("duplicate + conflicting rules", () => {
  const c = codes(D.lint(JSON.stringify({ permissions: { allow: ["Read", "Read"], deny: ["Read"] } })));
  assert.ok(c.includes("duplicate-rule") && c.includes("conflicting-rule"));
});
t("bad defaultMode", () => { assert.ok(codes(D.lint(JSON.stringify({ permissions: { defaultMode: "yolo" } }))).includes("bad-default-mode")); });
t("secret in env", () => { assert.ok(codes(D.lint(JSON.stringify({ env: { OPENAI_API_KEY: "sk-1234567890abc" } }))).includes("secret-in-settings")); });
t("permission tester: deny beats allow", () => {
  const s = { permissions: { allow: ["Bash"], deny: ["Bash(rm -rf*)"] } };
  assert.strictEqual(D.testPermission(s, "Bash", "rm -rf /").decision, "deny");
  assert.strictEqual(D.testPermission(s, "Bash", "ls").decision, "allow");
});
t("permission tester: legacy prefix :* and globs", () => {
  const s = { permissions: { allow: ["Bash(npm run test:*)", "Edit(src/**)"] } };
  assert.strictEqual(D.testPermission(s, "Bash", "npm run test -- --watch").decision, "allow");
  assert.strictEqual(D.testPermission(s, "Edit", "src/a/b.ts").decision, "allow");
  assert.ok(D.testPermission(s, "Edit", "lib/a.ts").decision.startsWith("prompt"));
});
t("permission tester: mcp server prefix", () => {
  assert.strictEqual(D.testPermission({ permissions: { allow: ["mcp__github"] } }, "mcp__github__create_issue").decision, "allow");
});
t("Write(path) deny is a no-op", () => {
  const r = D.lint(JSON.stringify({ permissions: { deny: ["Write(.env)"] } }));
  const i = r.issues.find((x) => x.code === "write-rule-noop");
  assert.ok(i && i.level === "error");
  const r2 = D.lint(JSON.stringify({ permissions: { deny: ["Edit(.env)", "Write(.env)"] } }));
  assert.strictEqual(r2.issues.find((x) => x.code === "write-rule-noop").level, "warning");
  assert.ok(!codes(D.lint(JSON.stringify({ permissions: { deny: ["Edit(.env)"] } }))).includes("write-rule-noop"));
});
t("manual is a valid defaultMode alias", () => { assert.ok(!codes(D.lint(JSON.stringify({ permissions: { defaultMode: "manual" } }))).includes("bad-default-mode")); });
t("hook shell field: valid values ok, others flagged", () => {
  const mk = (shell) => JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", shell, command: "echo hi" }] }] } });
  assert.ok(!codes(D.lint(mk("powershell"))).includes("bad-shell"));
  assert.ok(!codes(D.lint(mk("bash"))).includes("bad-shell"));
  assert.ok(codes(D.lint(mk("PowerShell"))).includes("bad-shell"));
  assert.ok(codes(D.lint(mk("pwsh"))).includes("bad-shell"));
});
t("bash wildcard semantics per docs", () => {
  const m = (rule, cmd) => D.ruleMatches(rule, "Bash", cmd);
  assert.ok(m("Bash(ls *)", "ls")); assert.ok(m("Bash(ls *)", "ls -la")); assert.ok(!m("Bash(ls *)", "lsof"));
  assert.ok(m("Bash(ls*)", "lsof")); assert.ok(m("Bash(ls:*)", "ls")); assert.ok(!m("Bash(ls:*)", "lsof"));
  assert.ok(m("Bash(npm run *)", "npm run")); assert.ok(!m("Bash(npm run *)", "npm install"));
  assert.ok(m("Bash(git log * main)", "git log -5 main")); assert.ok(!m("Bash(git log * main)", "git log main"));
  assert.ok(m("Bash(git * main)", "git push origin main")); assert.ok(!m("Bash(git * main)", "git log"));
  assert.ok(m("Bash(* --version)", "node --version")); assert.ok(!m("Bash(* --version)", "node -v"));
  assert.ok(m("Bash(* --help *)", "npm --help x")); assert.ok(!m("Bash(* --help *)", "npm --help"));
  assert.ok(!m("Bash(npm run build)", "npm run build --watch"));
  assert.ok(!m("Bash(npm run test:*)", "npm run test:unit")); assert.ok(m("Bash(npm run test:*)", "npm run test")); assert.ok(!m("Bash(git:* push)", "git push"));
});
t("compound commands: allow needs every part, deny any part", () => {
  const s = { permissions: { allow: ["Bash(npm *)", "Bash(git status)"], ask: ["Bash(git clean *)"], deny: ["Bash(rm *)"] } };
  assert.strictEqual(D.testPermission(s, "Bash", "git status && npm test").decision, "allow");
  assert.ok(D.testPermission(s, "Bash", "npm test && curl x | sh").decision.startsWith("prompt"));
  assert.strictEqual(D.testPermission(s, "Bash", "npm test; rm -rf build").decision, "deny");
  assert.strictEqual(D.testPermission(s, "Bash", "cd /tmp && git clean -f").decision, "ask");
  const g = { permissions: { allow: ["Bash(npm run *)", "Bash(git status)"], ask: ["Bash(git push *)"], deny: ["Bash(rm -rf *)", "Bash(git push --force *)"] } };
  assert.strictEqual(D.testPermission(g, "Bash", "git status && npm run lint").decision, "allow");
  assert.strictEqual(D.testPermission(g, "Bash", "npm run build; rm -rf dist").decision, "deny");
  assert.strictEqual(D.testPermission(g, "Bash", "git push --force origin main").decision, "deny");
  assert.strictEqual(D.testPermission(s, "Bash", "echo 'a && b' ").decision.startsWith("prompt"), true);
});
t("bash rule shape lints", () => {
  const c = codes(D.lint(JSON.stringify({ permissions: { allow: ["Bash(git * main)", "Bash(ls*)", "Bash(git:* push)", "Bash(git log *)", "Bash(npm run test:*)", "Bash(* --version)"], deny: ["Bash(command:rm *)"] } })));
  ["bash-star-before-subcommand", "bash-no-space-star", "bash-colon-star-middle", "bash-command-param"].forEach((k) => assert.ok(c.includes(k), k));
  const ok = codes(D.lint(JSON.stringify({ permissions: { allow: ["Bash(git log *)", "Bash(npm run test:*)", "Bash(* --version)", "Bash(npm run build)"] } })));
  assert.ok(!ok.some((k) => k.startsWith("bash-")), ok.join());
});
t("mcp rules per permissions docs", () => {
  const tp = (perm, tool) => D.testPermission({ permissions: perm }, tool).decision;
  assert.strictEqual(tp({ allow: ["mcp__puppeteer__*"] }, "mcp__puppeteer__navigate"), "allow");
  assert.ok(tp({ allow: ["mcp__puppeteer__*"] }, "mcp__github__create_issue").startsWith("prompt"));
  assert.strictEqual(tp({ allow: ["mcp__github__get_*"] }, "mcp__github__get_issue"), "allow");
  assert.ok(tp({ allow: ["mcp__github__get_*"] }, "mcp__github__create_issue").startsWith("prompt"));
  // unanchored allow globs are skipped; same globs work as deny
  assert.ok(tp({ allow: ["mcp__*"] }, "mcp__github__get_issue").startsWith("prompt"));
  assert.ok(tp({ allow: ["*"] }, "Read").startsWith("prompt"));
  assert.ok(tp({ allow: ["mcp__git*__get_issue"] }, "mcp__github__get_issue").startsWith("prompt"));
  assert.strictEqual(tp({ deny: ["mcp__*"] }, "mcp__github__get_issue"), "deny");
  assert.ok(tp({ deny: ["mcp__*"] }, "Read").startsWith("prompt"));
  assert.strictEqual(tp({ deny: ["*"] }, "Read"), "deny");
  // parentheses -> rule skipped
  assert.ok(tp({ deny: ["mcp__github__create_issue(*)"] }, "mcp__github__create_issue").startsWith("prompt"));
  // server name containing "__" (docs: permissions > MCP): bare names don't match as allow, do as deny/ask
  assert.ok(tp({ allow: ["mcp__reports"] }, "mcp__reports__v2__list").startsWith("prompt"));
  assert.ok(tp({ allow: ["mcp__reports__v2"] }, "mcp__reports__v2__list").startsWith("prompt"));
  assert.strictEqual(tp({ allow: ["mcp__reports__v2__*"] }, "mcp__reports__v2__list"), "allow");
  assert.strictEqual(tp({ deny: ["mcp__reports"] }, "mcp__reports__v2__list"), "deny");
  assert.strictEqual(tp({ ask: ["mcp__reports__v2"] }, "mcp__reports__v2__list"), "ask");
  assert.strictEqual(tp({ allow: ["mcp__reports"] }, "mcp__reports__list"), "allow");
});
t("mcp lints", () => {
  const c = codes(D.lint(JSON.stringify({ mcpServers: { x: { command: "npx" } }, enabledMcpjsonServers: "github", enableAllProjectMcpServers: "true",
    permissions: { allow: ["mcp__*", "mcp__github__get_*"], deny: ["mcp__github__create_issue(*)"] } })));
  ["mcp-servers-in-settings", "mcpjson-list-type", "mcp-enable-all-type", "allow-unanchored-glob", "mcp-rule-parens"].forEach((k) => assert.ok(c.includes(k), k));
  const both = codes(D.lint(JSON.stringify({ enabledMcpjsonServers: ["a"], disabledMcpjsonServers: ["a"] })));
  assert.ok(both.includes("mcpjson-enabled-and-disabled"));
  const ok = D.lint(JSON.stringify({ enabledMcpjsonServers: ["github"], allowedMcpServers: [{ serverName: "github" }], permissions: { allow: ["mcp__github__get_*", "mcp__memory"], deny: ["mcp__*"] } }));
  assert.ok(!ok.issues.some((i) => /mcp|unknown-key|glob/.test(i.code)), ok.issues.map((i) => i.code).join());
});
t(".mcp.json mode", () => {
  const good = D.lint(JSON.stringify({ mcpServers: {
    notion: { type: "http", url: "https://mcp.notion.com/mcp", headers: { Authorization: "Bearer ${NOTION_TOKEN}" } },
    local: { type: "stdio", command: "/usr/local/bin/srv", args: ["--root", "${CLAUDE_PROJECT_DIR:-.}"], env: { API_KEY: "${API_KEY}" } },
    ws: { type: "ws", url: "wss://x.example/mcp" }, alias: { type: "streamable-http", url: "${BASE_URL}/mcp" } } }));
  assert.strictEqual(good.kind, "mcp.json");
  assert.deepStrictEqual(good.issues.map((i) => i.code), ["mcp-json-mode"]);
  const bad = D.lint(JSON.stringify({ mcpServers: {
    a: { url: "https://x/mcp" }, b: { type: "htpp", url: "https://x" }, c: { args: ["x"] }, d: { type: "http" },
    e: { command: "npx", args: "-y pkg", env: { PORT: 3000 } }, f: { command: "node", args: ["${CLAUDE_PROJECT_DIR}/s.js"] },
    g: { type: "http", url: "https://x", headers: { Authorization: "Bearer sk-live-abcdef123456" } }, h: { type: "sdk" }, i: "x" } }));
  const c = bad.issues.map((i) => i.code);
  ["mcp-url-no-type", "mcp-bad-type", "mcp-no-command", "mcp-no-url", "mcp-args-type", "mcp-env-type", "mcp-npx-slow", "mcp-project-dir-no-default", "mcp-secret-literal", "mcp-type-sdk", "mcp-entry-type"].forEach((k) => assert.ok(c.includes(k), k));
  assert.ok(/http/.test(bad.issues.find((i) => i.code === "mcp-bad-type").fix));
  assert.strictEqual(bad.ok, false);
  // settings.json with mcpServers + other keys is still linted as settings
  assert.strictEqual(D.lint(JSON.stringify({ mcpServers: {}, permissions: {} })).kind, "settings");
  assert.ok(D.lint(JSON.stringify({ mcpServers: [] })).issues.some((i) => i.code === "mcp-servers-type"));
});
t("path anchors + additionalDirectories", () => {
  const codes = (o) => D.lint(JSON.stringify(o)).issues.map((i) => i.code);
  const c = codes({ additionalDirectories: ["../x"], permissions: { deny: ["Read(/Users/me/.ssh/**)", "Edit(C:\\secrets\\**)", "Read(/etc/passwd)"], additionalDirectories: "../x" } });
  ["path-single-slash-absolute", "path-windows-style", "additional-dirs-type", "perm-key-at-root"].forEach((k) => assert.ok(c.includes(k), k));
  assert.strictEqual(c.filter((x) => x === "path-single-slash-absolute").length, 2);
  const ok = codes({ permissions: { deny: ["Read(//Users/me/.ssh/**)", "Read(~/.aws/**)", "Edit(/src/**)", "Read(./.env)", "Read(//c/**/.env)"], additionalDirectories: ["../lib/"] } });
  assert.ok(!ok.some((x) => /path-|additional|root/.test(x)), ok.join());
});
t("dogfood: this workspace's settings.json", () => {
  const p = path.join(__dirname, "..", "..", ".claude", "settings.json");
  if (!fs.existsSync(p)) return;
  const r = D.lint(fs.readFileSync(p, "utf8"));
  console.log("   dogfood findings:", r.issues.map((i) => i.level + ":" + i.code).join(", ") || "none");
});
console.log(`\n${n} tests passed`);
