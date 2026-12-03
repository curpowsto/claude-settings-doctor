# Claude Code Settings Doctor

**Live tool → https://wangsheng190331-crypto.github.io/claude-settings-doctor/**

Free, browser-only linter for Claude Code `settings.json` (nothing is uploaded). It finds:

- **Broken JSON** — UTF-8 BOM (PowerShell `Set-Content`/`Out-File`), trailing commas, comments, single quotes — with line numbers. An unparseable file silently drops every hook and deny rule in it.
- **Hooks that never fire** — misspelled/wrong-case events, events outside `hooks`, missing inner `hooks: [...]`, lowercase matchers (`bash`), bad regex, relative script paths, timeouts in ms, `disableAllHooks`.
- **Permission rules that do nothing** — `Write(path)` rules (path rules for file tools are written as `Edit(path)`), duplicates, rules in both allow and deny, invalid `defaultMode`, `Bash` allowed with no deny guard.
- **Secrets** in committed `env`.

Plus a **permission rule tester** (deny → ask → allow) and [troubleshooting guides](https://wangsheng190331-crypto.github.io/claude-settings-doctor/fix/).

## Free guardrails for unattended runs

Running Claude Code from cron / `claude -p` with nobody watching? Minimum safe setup:

1. Valid settings files (run the Doctor) — one JSON error silently drops every deny rule and hook in that file.
2. Explicit `allow` rules or `--allowedTools` instead of bypassing permissions — [guide](https://wangsheng190331-crypto.github.io/claude-settings-doctor/fix/headless-p-mode-permission-denied/).
3. A `PreToolUse` hook that blocks shell writes to `.claude/settings*` and `.claude/hooks/`, because `Edit()` deny rules don't cover `Bash` — [copy-paste hook](https://wangsheng190331-crypto.github.io/claude-settings-doctor/fix/deny-rules-shell-bypass/).
4. A loop with a lock file, a STOP file and a spend cap — [walkthrough](https://wangsheng190331-crypto.github.io/claude-settings-doctor/fix/run-claude-code-unattended/).

A packaged, tested version (hooks + heartbeat scripts + templates) is planned — 👍 [issue #1](https://github.com/wangsheng190331-crypto/claude-settings-doctor/issues/1) if you'd use it.

## CLI / CI usage

```bash
node -e 'const d=require("./lint.js");const r=d.lint(require("fs").readFileSync(".claude/settings.json","utf8"));r.issues.forEach(i=>console.log(i.level,i.code,i.message));process.exit(r.issues.some(i=>i.level==="error")?1:0)'
```

## Develop

- `node test.js` — tests
- `node build-pages.js && node check-links.js` — rebuild `fix/` guides, sitemap, robots.txt and verify links

Found a false positive or a missing check? Open an issue — corrections are very welcome.

Unofficial; not affiliated with Anthropic. MIT licensed.
