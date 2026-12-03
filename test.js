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
t("dogfood: this workspace's settings.json", () => {
  const p = path.join(__dirname, "..", "..", ".claude", "settings.json");
  if (!fs.existsSync(p)) return;
  const r = D.lint(fs.readFileSync(p, "utf8"));
  console.log("   dogfood findings:", r.issues.map((i) => i.level + ":" + i.code).join(", ") || "none");
});
console.log(`\n${n} tests passed`);
